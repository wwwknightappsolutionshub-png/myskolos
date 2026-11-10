#!/usr/bin/env node
/**
 * Real ClamAV engine gate runner.
 *
 * Exit codes:
 *   0 — real-engine tests executed and passed
 *   1 — FAIL (tests failed, or REQUIRE_REAL_CLAMAV=1 with no usable engine)
 *   2 — BLOCKED (optional local mode: no usable engine; not a false PASS)
 *
 * Skipped node:test cases are never treated as success. In required mode the
 * suite refuses to skip; in optional mode this wrapper exits 2 before invoking
 * the suite when no engine is reachable.
 */
import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { createConnection } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const required = process.env.REQUIRE_REAL_CLAMAV === '1';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testFile = path.join(root, 'packages/db/src/integration/clamav-real.engine.test.ts');

function connectPing(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, timeoutMs);
    socket.once('connect', () => {
      socket.write(Buffer.from('zPING\0'));
    });
    socket.on('data', (chunk) => {
      clearTimeout(timer);
      const text = chunk.toString('utf8');
      socket.destroy();
      resolve(/PONG/i.test(text));
    });
    socket.once('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

async function probeDaemon() {
  const host = (process.env.CLAMAV_DAEMON_HOST ?? '').trim();
  if (!host) return { ok: false, reason: 'CLAMAV_DAEMON_HOST unset' };
  const port = Number(process.env.CLAMAV_DAEMON_PORT ?? '3310');
  if (!Number.isFinite(port) || port <= 0) {
    return { ok: false, reason: 'invalid CLAMAV_DAEMON_PORT' };
  }
  const ok = await connectPing(host, port, 2500);
  return ok
    ? { ok: true, reason: `daemon ${host}:${port} PONG` }
    : { ok: false, reason: `daemon ${host}:${port} not responding` };
}

async function probeLocal() {
  const executablePath = (process.env.CLAMAV_CLAMSCAN_PATH ?? '').trim();
  if (!executablePath) return { ok: false, reason: 'CLAMAV_CLAMSCAN_PATH unset' };
  if (!path.isAbsolute(executablePath)) {
    return { ok: false, reason: 'CLAMAV_CLAMSCAN_PATH must be absolute' };
  }
  const base = path.basename(executablePath).toLowerCase();
  if (base !== 'clamscan' && base !== 'clamscan.exe') {
    return { ok: false, reason: 'CLAMAV_CLAMSCAN_PATH basename must be clamscan' };
  }
  try {
    await access(executablePath);
    return { ok: true, reason: `local ${executablePath}` };
  } catch {
    return { ok: false, reason: `local executable missing: ${executablePath}` };
  }
}

function runNodeTest() {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', '--test', '--test-force-exit', testFile],
      {
        cwd: path.join(root, 'packages/db'),
        env: {
          ...process.env,
          // Suite must not skip when we already verified an engine exists,
          // and must fail hard in CI.
          REQUIRE_REAL_CLAMAV: required ? '1' : (process.env.REQUIRE_REAL_CLAMAV ?? '0'),
          FILE_SCANNER: process.env.FILE_SCANNER ?? 'orchestrated',
        },
        stdio: 'inherit',
        shell: false,
        windowsHide: true,
      },
    );
    child.on('error', (err) => {
      console.error('[clamav-engine] failed to spawn test process:', err.message);
      resolve(1);
    });
    child.on('close', (code) => resolve(code === null ? 1 : code));
  });
}

const daemon = await probeDaemon();
const local = await probeLocal();

console.log(`[clamav-engine] mode=${required ? 'REQUIRED' : 'optional'}`);
console.log(`[clamav-engine] daemon: ${daemon.ok ? 'OK' : 'NO'} (${daemon.reason})`);
console.log(`[clamav-engine] local:  ${local.ok ? 'OK' : 'NO'} (${local.reason})`);

if (!daemon.ok && !local.ok) {
  const msg =
    'BLOCKED: no usable ClamAV daemon or local clamscan. Real-engine acceptance cannot pass without a live engine.';
  console.error(`[clamav-engine] ${msg}`);
  if (required) {
    console.error('[clamav-engine] REQUIRE_REAL_CLAMAV=1 → FAIL (exit 1)');
    process.exit(1);
  }
  console.error('[clamav-engine] optional mode → BLOCKED (exit 2); not counted as PASS');
  process.exit(2);
}

const code = await runNodeTest();
if (code !== 0) {
  console.error(`[clamav-engine] real-engine tests FAILED (exit ${code})`);
  process.exit(code);
}
console.log('[clamav-engine] real-engine tests PASS');
process.exit(0);
