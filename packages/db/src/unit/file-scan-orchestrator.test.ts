import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BuiltInDocumentSafetyScanner } from '../scanners/builtin-document-safety.js';
import { OrchestratingFileScanner } from '../scanners/orchestrator.js';
import {
  EICAR_SIGNATURE,
  baseResult,
  type FileScanner,
  type ScanResult,
} from '../scanners/types.js';
import {
  TestFixtureFileScanner,
  UnavailableFileScanner,
  resolveFileScanner,
  scanAuthorizesAcceptance,
} from '../file-scan.js';

function pdfOk(): Buffer {
  return Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
}

function pdfWithJs(): Buffer {
  return Buffer.from('%PDF-1.4\n/JavaScript (alert)\ntrailer<<>>\n%%EOF\n', 'utf8');
}

class MockMalwareScanner implements FileScanner {
  constructor(
    readonly engine: string,
    private readonly result: Omit<ScanResult, 'contentSha256'> & { contentSha256?: string },
  ) {}
  async scan(bytes: Buffer): Promise<ScanResult> {
    return baseResult({ ...this.result, bytes });
  }
}

test('built-in detects EICAR and never authorizes alone on clean PDF', async () => {
  const builtin = new BuiltInDocumentSafetyScanner();
  const eicar = await builtin.scan(Buffer.from(EICAR_SIGNATURE, 'ascii'), 'text/plain');
  assert.equal(eicar.status, 'infected');
  assert.equal(eicar.authorizesAcceptance, false);

  const ok = await builtin.scan(pdfOk(), 'application/pdf');
  assert.equal(ok.builtinVerdict, 'ok');
  assert.equal(ok.authorizesAcceptance, false);
  assert.notEqual(ok.status, 'clean');
});

test('built-in flags risky PDF active content', async () => {
  const builtin = new BuiltInDocumentSafetyScanner();
  const r = await builtin.scan(pdfWithJs(), 'application/pdf');
  assert.equal(r.builtinVerdict, 'suspicious');
  assert.equal(r.authorizesAcceptance, false);
  assert.equal(r.status, 'failed');
});

test('orchestrator refuses acceptance when only built-in is available', async () => {
  const orch = new OrchestratingFileScanner(process.env, {
    daemon: null,
    local: null,
  });
  const r = await orch.scan(pdfOk(), 'application/pdf');
  assert.equal(scanAuthorizesAcceptance(r), false);
  assert.equal(r.status, 'unavailable');
  assert.match(r.detail, /No trusted ClamAV/i);
});

test('orchestrator accepts only when trusted ClamAV returns authorizing clean', async () => {
  const daemon = new MockMalwareScanner('clamav_daemon', {
    status: 'clean',
    engine: 'clamav_daemon',
    detail: 'mock clean',
    authorizesAcceptance: true,
  });
  const orch = new OrchestratingFileScanner(process.env, {
    daemon: daemon as never,
    local: null,
  });
  const r = await orch.scan(pdfOk(), 'application/pdf');
  assert.equal(r.status, 'clean');
  assert.equal(scanAuthorizesAcceptance(r), true);
});

test('orchestrator infection from built-in is final; later clean cannot override', async () => {
  const daemon = new MockMalwareScanner('clamav_daemon', {
    status: 'clean',
    engine: 'clamav_daemon',
    detail: 'should not run to accept',
    authorizesAcceptance: true,
  });
  const orch = new OrchestratingFileScanner(process.env, {
    daemon: daemon as never,
    local: null,
  });
  const r = await orch.scan(Buffer.from(EICAR_SIGNATURE, 'ascii'), 'text/plain');
  assert.equal(r.status, 'infected');
  assert.equal(scanAuthorizesAcceptance(r), false);
});

test('orchestrator falls back to local when daemon unavailable', async () => {
  const daemon = new MockMalwareScanner('clamav_daemon', {
    status: 'unavailable',
    engine: 'clamav_daemon',
    detail: 'down',
    authorizesAcceptance: false,
  });
  const local = new MockMalwareScanner('clamav_local', {
    status: 'clean',
    engine: 'clamav_local',
    detail: 'local clean',
    authorizesAcceptance: true,
  });
  const orch = new OrchestratingFileScanner(process.env, {
    daemon: daemon as never,
    local: local as never,
  });
  const r = await orch.scan(pdfOk(), 'application/pdf');
  assert.equal(r.status, 'clean');
  assert.match(r.engine, /clamav_local/);
  assert.equal(scanAuthorizesAcceptance(r), true);
});

test('orchestrator does not treat daemon clean without authorizesAcceptance', async () => {
  const daemon = new MockMalwareScanner('clamav_daemon', {
    status: 'clean',
    engine: 'clamav_daemon',
    detail: 'stale signatures simulated',
    authorizesAcceptance: false,
  });
  const orch = new OrchestratingFileScanner(process.env, {
    daemon: daemon as never,
    local: null,
  });
  const r = await orch.scan(pdfOk(), 'application/pdf');
  assert.equal(scanAuthorizesAcceptance(r), false);
});

test('resolveFileScanner never silently uses test_fixture for orchestrated mode', () => {
  const prev = { ...process.env };
  try {
    process.env.FILE_SCANNER = 'orchestrated';
    delete process.env.CLAMAV_DAEMON_HOST;
    delete process.env.CLAMAV_CLAMSCAN_PATH;
    const scanner = resolveFileScanner(process.env);
    assert.equal(scanner.engine, 'orchestrated');
    assert.ok(!(scanner instanceof TestFixtureFileScanner));
    assert.ok(!(scanner instanceof UnavailableFileScanner));
  } finally {
    process.env.FILE_SCANNER = prev.FILE_SCANNER;
    if (prev.CLAMAV_DAEMON_HOST) process.env.CLAMAV_DAEMON_HOST = prev.CLAMAV_DAEMON_HOST;
    if (prev.CLAMAV_CLAMSCAN_PATH) process.env.CLAMAV_CLAMSCAN_PATH = prev.CLAMAV_CLAMSCAN_PATH;
  }
});
