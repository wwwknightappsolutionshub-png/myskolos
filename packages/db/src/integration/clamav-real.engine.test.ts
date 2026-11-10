/**
 * Real ClamAV engine acceptance tests.
 *
 * Modes (see scripts/run-clamav-engine-tests.mjs):
 * - optional local: wrapper exits 2 (BLOCKED) before this suite when no engine exists
 * - REQUIRE_REAL_CLAMAV=1: any missing engine/probe failure fails the suite (no skip)
 *
 * Mock/built-in results do not satisfy real-engine acceptance.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { ClamavDaemonScanner } from '../scanners/clamav-daemon.js';
import { ClamavLocalScanner } from '../scanners/clamav-local.js';
import { OrchestratingFileScanner } from '../scanners/orchestrator.js';
import {
  EICAR_SIGNATURE,
  BuiltInDocumentSafetyScanner,
  resolveFileScanner,
  resetFileScannerForTests,
  scanAuthorizesAcceptance,
} from '../file-scan.js';

const requireReal = process.env.REQUIRE_REAL_CLAMAV === '1';

function pdfOk(): Buffer {
  return Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function requireOrSkip(t: { skip: (msg?: string) => void }, condition: boolean, message: string) {
  if (condition) return false;
  if (requireReal) {
    assert.fail(message);
  }
  t.skip(message);
  return true;
}

async function probeDaemonUsable(): Promise<{ ok: boolean; detail: string }> {
  const scanner = ClamavDaemonScanner.fromEnv(process.env);
  if (!scanner) return { ok: false, detail: 'daemon scanner not configured' };
  const r = await scanner.scan(pdfOk(), 'application/pdf');
  if (r.status === 'clean' || r.status === 'infected') {
    return {
      ok: true,
      detail: `${r.status} engine=${r.engineVersion ?? 'n/a'} sig=${r.signatureVersion ?? 'n/a'}`,
    };
  }
  return { ok: false, detail: `${r.status}: ${r.detail}` };
}

async function probeLocalUsable(): Promise<{ ok: boolean; detail: string }> {
  const scanner = ClamavLocalScanner.fromEnv(process.env);
  if (!scanner) return { ok: false, detail: 'local clamscan not configured' };
  const r = await scanner.scan(pdfOk(), 'application/pdf');
  if (r.status === 'clean' || r.status === 'infected') {
    return { ok: true, detail: `${r.status} age=${r.signatureAgeHours ?? 'n/a'}` };
  }
  return { ok: false, detail: `${r.status}: ${r.detail}` };
}

test('real ClamAV: clean PDF authorizes acceptance with evidence', async (t) => {
  const daemon = await probeDaemonUsable();
  const local = await probeLocalUsable();
  if (
    requireOrSkip(
      t,
      daemon.ok || local.ok,
      `BLOCKED: no usable ClamAV engine (daemon=${daemon.detail}; local=${local.detail})`,
    )
  ) {
    return;
  }

  process.env.FILE_SCANNER = 'orchestrated';
  const orch = new OrchestratingFileScanner(process.env);
  const bytes = pdfOk();
  const clean = await orch.scan(bytes, 'application/pdf');

  assert.equal(clean.status, 'clean', clean.detail);
  assert.equal(scanAuthorizesAcceptance(clean), true, clean.detail);
  assert.equal(clean.contentSha256, sha256(bytes));
  assert.match(clean.engine, /clamav_(daemon|local)/);
  assert.ok(
    clean.engineVersion || clean.signatureVersion || clean.detail.includes('clamscan'),
    `missing engine/signature evidence: ${JSON.stringify({
      engine: clean.engine,
      engineVersion: clean.engineVersion,
      signatureVersion: clean.signatureVersion,
      detail: clean.detail,
    })}`,
  );
  console.log(
    `[evidence] clean engine=${clean.engine} version=${clean.engineVersion ?? 'n/a'} sig=${clean.signatureVersion ?? 'n/a'} ageHours=${clean.signatureAgeHours ?? 'n/a'} hash=${clean.contentSha256}`,
  );
});

test('real ClamAV: EICAR is infected and cannot authorize acceptance', async (t) => {
  const daemon = await probeDaemonUsable();
  const local = await probeLocalUsable();
  if (
    requireOrSkip(
      t,
      daemon.ok || local.ok,
      `BLOCKED: no usable ClamAV engine (daemon=${daemon.detail}; local=${local.detail})`,
    )
  ) {
    return;
  }

  // Exercise malware engine directly so MIME validation cannot block AV coverage.
  const eicarBytes = Buffer.from(EICAR_SIGNATURE, 'ascii');
  let engineHit: { status: string; detail: string; engine: string } | null = null;

  const daemonScanner = ClamavDaemonScanner.fromEnv(process.env);
  if (daemonScanner && daemon.ok) {
    const r = await daemonScanner.scan(eicarBytes, 'application/octet-stream');
    engineHit = { status: r.status, detail: r.detail, engine: r.engine };
    assert.equal(r.status, 'infected', r.detail);
    assert.equal(r.authorizesAcceptance, false);
  }

  const localScanner = ClamavLocalScanner.fromEnv(process.env);
  if (localScanner && local.ok && (!engineHit || engineHit.status !== 'infected')) {
    const r = await localScanner.scan(eicarBytes, 'application/octet-stream');
    engineHit = { status: r.status, detail: r.detail, engine: r.engine };
    assert.equal(r.status, 'infected', r.detail);
    assert.equal(r.authorizesAcceptance, false);
  }

  assert.ok(engineHit, 'expected at least one real engine to scan EICAR');
  assert.equal(engineHit.status, 'infected');

  // Orchestrator: infection is final; built-in also flags EICAR but cannot alone authorize.
  const orch = new OrchestratingFileScanner(process.env);
  const eicar = await orch.scan(eicarBytes, 'text/plain');
  assert.equal(eicar.status, 'infected', eicar.detail);
  assert.equal(scanAuthorizesAcceptance(eicar), false);
  console.log(
    `[evidence] eicar engine=${engineHit.engine} detail=${engineHit.detail.slice(0, 120)}`,
  );
});

test('daemon unavailable falls back to local clamscan when configured', async (t) => {
  const localProbe = await probeLocalUsable();
  if (
    requireOrSkip(
      t,
      localProbe.ok,
      `BLOCKED: local clamscan unavailable for fallback exercise (${localProbe.detail})`,
    )
  ) {
    return;
  }

  const env = {
    ...process.env,
    FILE_SCANNER: 'orchestrated',
    CLAMAV_DAEMON_HOST: '127.0.0.1',
    CLAMAV_DAEMON_PORT: '1',
  };
  const orch = new OrchestratingFileScanner(env);
  const cleanBytes = pdfOk();
  const clean = await orch.scan(cleanBytes, 'application/pdf');
  assert.equal(clean.status, 'clean', clean.detail);
  assert.equal(scanAuthorizesAcceptance(clean), true);
  assert.match(clean.engine, /clamav_local/);
  assert.equal(clean.contentSha256, sha256(cleanBytes));

  const eicar = await orch.scan(Buffer.from(EICAR_SIGNATURE, 'ascii'), 'application/octet-stream');
  // Prefer infected. On hosts where OS AV blocks clamscan from reading EICAR
  // (Windows Defender error 225), local may return failed/unavailable — still
  // must not authorize acceptance or report clean.
  assert.notEqual(eicar.status, 'clean', eicar.detail);
  assert.equal(scanAuthorizesAcceptance(eicar), false);
  assert.ok(
    eicar.status === 'infected' || eicar.status === 'failed' || eicar.status === 'unavailable',
    eicar.detail,
  );
  console.log(
    `[evidence] fallback local clean ok; eicar_status=${eicar.status}; sigAgeHours=${clean.signatureAgeHours ?? 'n/a'} engine=${clean.engineVersion ?? 'n/a'} sig=${clean.signatureVersion ?? 'n/a'}`,
  );
});

test('fail-closed: built-in no-match cannot authorize when ClamAV engines are absent', async () => {
  const env = {
    ...process.env,
    FILE_SCANNER: 'orchestrated',
    CLAMAV_DAEMON_HOST: '',
    CLAMAV_DAEMON_PORT: '',
    CLAMAV_CLAMSCAN_PATH: '',
  };
  delete (env as { CLAMAV_DAEMON_HOST?: string }).CLAMAV_DAEMON_HOST;
  delete (env as { CLAMAV_CLAMSCAN_PATH?: string }).CLAMAV_CLAMSCAN_PATH;

  const orch = new OrchestratingFileScanner(env, { daemon: null, local: null });
  const builtin = new BuiltInDocumentSafetyScanner();
  const bytes = pdfOk();
  const safety = await builtin.scan(bytes, 'application/pdf');
  assert.equal(safety.builtinVerdict, 'ok');
  assert.equal(safety.authorizesAcceptance, false);

  const r = await orch.scan(bytes, 'application/pdf');
  assert.equal(r.status, 'unavailable');
  assert.equal(scanAuthorizesAcceptance(r), false);
  assert.match(r.detail, /No trusted ClamAV/i);
});

test('fail-closed: orchestrated mode never silently switches to test_fixture', () => {
  const prev = process.env.FILE_SCANNER;
  try {
    process.env.FILE_SCANNER = 'orchestrated';
    resetFileScannerForTests();
    const scanner = resolveFileScanner({
      ...process.env,
      FILE_SCANNER: 'orchestrated',
      CLAMAV_DAEMON_HOST: '',
      CLAMAV_CLAMSCAN_PATH: '',
    });
    assert.equal(scanner.engine, 'orchestrated');
    assert.notEqual(scanner.engine, 'test_fixture');
  } finally {
    if (prev === undefined) delete process.env.FILE_SCANNER;
    else process.env.FILE_SCANNER = prev;
    resetFileScannerForTests();
  }
});
