import assert from 'node:assert/strict';
import { formatReadinessCheck, parseReadinessJson } from './readiness-display.js';

assert.equal(formatReadinessCheck(undefined), '—');
assert.equal(formatReadinessCheck({ state: 'ok', detail: 'reachable' }), 'ok — reachable');

const ready = parseReadinessJson({
  status: 'ready',
  checks: { controlDatabase: { state: 'ok', detail: 'ping' } },
});
assert.equal(ready?.status, 'ready');
assert.equal(formatReadinessCheck(ready?.checks?.controlDatabase), 'ok — ping');

const wrapped = parseReadinessJson({
  statusCode: 503,
  message: { status: 'not_ready', checks: { controlDatabase: { state: 'fail', detail: 'down' } } },
});
assert.equal(wrapped?.status, 'not_ready');

console.log('readiness-display.test.ts: PASS');