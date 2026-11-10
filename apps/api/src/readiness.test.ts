import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideReadiness, withTimeout, type ReadinessCheck } from './readiness.js';

function check(state: ReadinessCheck['state'], required: boolean): ReadinessCheck {
  return { state, required, detail: state };
}

test('required failure makes readiness not ready', () => {
  const report = decideReadiness({
    controlDatabase: check('fail', true),
    redis: check('disabled', false),
  });
  assert.equal(report.status, 'not_ready');
  assert.equal(report.scope, 'local_dependency_probes');
  assert.match(report.residualRisk, /Contabo/);
});

test('optional failure stays ready when required checks pass', () => {
  const report = decideReadiness({
    controlDatabase: check('ok', true),
    redis: check('unavailable', false),
    worker: check('unavailable', false),
  });
  assert.equal(report.status, 'ready');
});

test('required timeout is not ready', () => {
  const report = decideReadiness({ controlDatabase: check('timeout', true) });
  assert.equal(report.status, 'not_ready');
});

test('disabled optional service is not treated as healthy-required', () => {
  const report = decideReadiness({
    controlDatabase: check('ok', true),
    virusScanner: check('disabled', false),
  });
  assert.equal(report.status, 'ready');
  assert.equal(report.checks.virusScanner?.state, 'disabled');
});

test('withTimeout rejects a slow probe', async () => {
  await assert.rejects(
    () => withTimeout(new Promise((resolve) => setTimeout(resolve, 50)), 10),
    /timeout/,
  );
});
