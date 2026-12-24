#!/usr/bin/env node
/**
 * Multi-host Playwright harness:
 * 1) Provision School A/B + synthetic credentials
 * 2) Start Nest API + Next web with Origin allowlist for school hosts
 * 3) Run Playwright (fails closed if browsers/services missing)
 * 4) Cleanup tenant DBs
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { BROWSER_E2E_PHASES } from './browser-e2e-phases.mjs';
import { createServer } from 'node:net';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const credFile = join(root, '.playwright', 'credentials.json');
const webPort = process.env.PLAYWRIGHT_WEB_PORT || '3000';
const apiPort = process.env.PLAYWRIGHT_API_PORT || '4000';
const defaultBrowsersPath = join(root, '.cache', 'ms-playwright');

function headlessShellReady(dir) {
  if (!existsSync(dir)) return false;
  for (const name of readdirSync(dir)) {
    if (!name.startsWith('chromium_headless_shell')) continue;
    for (const sub of ['chrome-headless-shell-win64', 'chrome-headless-shell-win32', 'chrome-linux', 'chrome-mac']) {
      const exe =
        process.platform === 'win32'
          ? join(dir, name, sub, 'chrome-headless-shell.exe')
          : join(dir, name, sub, 'chrome-headless-shell');
      if (existsSync(exe)) return true;
    }
  }
  return false;
}

function ensurePlaywrightBrowsers() {
  const dir = process.env.PLAYWRIGHT_BROWSERS_PATH || defaultBrowsersPath;
  process.env.PLAYWRIGHT_BROWSERS_PATH = dir;
  mkdirSync(dir, { recursive: true });
  if (headlessShellReady(dir)) return;
  console.log(`Installing Playwright Chromium to ${dir}…`);
  const inst = run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', [
    '--filter',
    '@myskolos/web',
    'exec',
    'playwright',
    'install',
    'chromium',
  ]);
  if (inst.status !== 0 || !headlessShellReady(dir)) {
    console.error(
      'test:e2e:browser BLOCKED — Playwright Chromium missing. Run: pnpm --filter @myskolos/web exec playwright install chromium',
    );
    process.exit(inst.status ?? 1);
  }
}

async function assertPortsAvailable() {
  const busy = [];
  for (const port of [Number(webPort), Number(apiPort)]) {
    if (!(await portIsFree(port))) busy.push(String(port));
  }
  if (busy.length > 0) {
    console.error(
      `test:e2e:browser BLOCKED — port(s) already in use: ${busy.join(', ')}. Stop other Next/API/E2E processes.`,
    );
    process.exit(1);
  }
}

function provisionSchools() {
  return run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', [
    '--filter',
    '@myskolos/db',
    'exec',
    'tsx',
    'src/scripts/provision-browser-e2e.ts',
  ]);
}

function loadDotEnv() {
  const file = join(root, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const k = t.slice(0, i);
    const v = t.slice(i + 1);
    if (!(k in process.env)) process.env[k] = v;
  }
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, {
    cwd: root,
    env: process.env,
    encoding: 'utf8',
    shell: true,
    stdio: 'inherit',
    ...opts,
  });
}

async function waitHttp(url, attempts = 180) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      // Next may return 404/500 during first compile; any HTTP response means the server is up.
      if (res.status > 0) return;
    } catch {
      /* retry */
    }
    await sleep(1000);
  }
  throw new Error(`Service not reachable: ${url}`);
}

/** Compile Next auth proxy routes before the first Playwright login (avoids CSRF cold-start races). */
async function warmSchoolAuthCompile(schoolHost) {
  const base = `http://127.0.0.1:${webPort}`;
  const headers = { Host: schoolHost };
  const paths = ['/welcome', '/api/v1/auth/csrf'];
  for (const path of paths) {
    const res = await fetch(`${base}${path}`, {
      headers,
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok && res.status !== 404) {
      console.warn(`[warm] ${path} HTTP ${res.status}`);
    }
  }
}

function start(cmd, args, env) {
  // Write server logs straight to the terminal. Playwright below is started with
  // spawnSync, which freezes this process, so a pipe would not be read and a full
  // pipe would stall the web and API servers on their next log write.
  const child = spawn(cmd, args, {
    cwd: root,
    env: { ...process.env, ...env },
    shell: true,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  child.on('exit', (code, signal) => {
    if (code && code !== 0) {
      console.error(`[svc] process exited code=${code} signal=${signal}`);
    }
  });
  return child;
}

/**
 * Windows-only tree kill. `taskkill` is not on this machine's Node PATH, so the
 * executable is taken from System32. The command is not run through a shell, and
 * a missing file or a non-zero status is returned to the caller.
 */
function windowsTaskkillExe() {
  const rootDir = process.env.SystemRoot || process.env.WINDIR;
  if (!rootDir) return null;
  return join(rootDir, 'System32', 'taskkill.exe');
}

function terminateWindowsTree(pid, exe = windowsTaskkillExe()) {
  if (!exe || !existsSync(exe)) {
    return {
      ok: false,
      detail: `taskkill.exe not found at ${exe ?? '(SystemRoot and WINDIR are unset)'}`,
    };
  }
  const result = spawnSync(exe, ['/PID', String(pid), '/T', '/F'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
  if (result.error || result.status !== 0) {
    return {
      ok: false,
      detail: `taskkill status=${result.status ?? 'null'} signal=${result.signal ?? 'null'} error=${result.error ? result.error.message : 'none'}${output ? ` output=${output}` : ''}`,
    };
  }
  return { ok: true, detail: output || 'taskkill exit 0' };
}

function waitForExit(child, timeoutMs) {
  if (!child || child.exitCode != null || typeof child.once !== 'function') return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(child.exitCode != null), timeoutMs);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

function portIsFree(port) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

async function waitUntilPortsFree(ports, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let busy = ports;
  while (Date.now() <= deadline) {
    busy = [];
    for (const port of ports) {
      if (!(await portIsFree(port))) busy.push(port);
    }
    if (busy.length === 0) return [];
    await sleep(200);
  }
  return busy;
}

/** Stop one server tree. A failure here must not skip the other server. */
async function stopServer(child, label) {
  if (!child) return [];
  if (child.exitCode != null && !child.pid) return [];
  const problems = [];
  if (process.platform === 'win32') {
    if (child.pid && child.exitCode == null) {
      const killed = terminateWindowsTree(child.pid);
      console.log(`[svc] ${label} termination: ${killed.detail}`);
      if (!killed.ok) problems.push(`${label}: ${killed.detail}`);
    } else {
      console.log(`[svc] ${label} shell already exited code=${child.exitCode}`);
    }
  } else if (child.exitCode == null) {
    child.kill('SIGTERM');
  }
  const exited = await waitForExit(child, 15_000);
  if (!exited) problems.push(`${label}: pid ${child.pid} still running after termination wait`);
  return problems;
}

function parseHarnessArgs(argv) {
  const phased = argv.includes('--phased');
  const playwrightArgs = argv.filter((a) => a !== '--phased');
  return { phased, playwrightArgs };
}

function assertPhaseCoverage() {
  const e2eDir = join(root, 'apps', 'web', 'e2e');
  const onDisk = readdirSync(e2eDir)
    .filter((f) => f.endsWith('.spec.ts'))
    .sort();
  const inPhases = BROWSER_E2E_PHASES.flatMap((p) =>
    p.files.map((f) => f.replace(/^e2e\//, '')),
  ).sort();
  if (onDisk.join('\n') !== inPhases.join('\n')) {
    const missing = onDisk.filter((f) => !inPhases.includes(f));
    const extra = inPhases.filter((f) => !onDisk.includes(f));
    throw new Error(
      `browser-e2e phases do not match apps/web/e2e/*.spec.ts (missing=${missing.join(',')}; extra=${extra.join(',')})`,
    );
  }
}

function runPlaywright(credFile, origins, specFiles, playwrightArgs) {
  return run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', [
    '--filter',
    '@myskolos/web',
    'exec',
    'playwright',
    'test',
    '--config=playwright.config.ts',
    ...specFiles,
    ...playwrightArgs,
  ], {
    env: {
      ...process.env,
      PLAYWRIGHT_CREDENTIALS_FILE: credFile,
      PLAYWRIGHT_WEB_PORT: webPort,
      PLAYWRIGHT_API_PORT: apiPort,
      PLAYWRIGHT_BASE_URL: `http://127.0.0.1:${webPort}`,
      PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
      WEB_ORIGIN_ALLOWLIST: origins,
    },
  });
}

async function cleanupTenants() {
  const cleanup = run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', [
    '--filter',
    '@myskolos/db',
    'exec',
    'tsx',
    'src/scripts/cleanup-browser-e2e.ts',
  ]);
  return cleanup.status ?? 1;
}

async function main() {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TRUSTED_HOST_SUFFIX = process.env.TRUSTED_HOST_SUFFIX || '.localhost';
  process.env.PLAYWRIGHT_WEB_PORT = webPort;
  process.env.PLAYWRIGHT_API_PORT = apiPort;
  process.env.PLAYWRIGHT_BASE_URL = `http://127.0.0.1:${webPort}`;

  await assertPortsAvailable();
  ensurePlaywrightBrowsers();

  // Check playwright binary
  const pwCheck = run(
    process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
    ['--filter', '@myskolos/web', 'exec', 'playwright', '--version'],
    { stdio: 'pipe' },
  );
  if (pwCheck.status !== 0) {
    console.error(
      'test:e2e:browser BLOCKED — Playwright CLI unavailable. Run: pnpm --filter @myskolos/web exec playwright install chromium',
    );
    process.exit(1);
  }

  console.log('Provisioning synthetic School A/B…');
  let prov = provisionSchools();
  if (prov.status !== 0 || !existsSync(credFile)) {
    console.warn('Provisioning failed — retrying once after 3s (PostgreSQL 57P01 / idle drop)…');
    await sleep(3000);
    prov = provisionSchools();
  }
  if (prov.status !== 0 || !existsSync(credFile)) {
    console.error('test:e2e:browser FAILED — provisioning did not write credentials');
    process.exit(prov.status ?? 1);
  }
  const creds = JSON.parse(readFileSync(credFile, 'utf8'));
  const origins = creds.origins.join(',');
  const marketingIngestSecret =
    process.env.MARKETING_CONTACT_INGEST_SECRET?.trim() ||
    'browser_e2e_marketing_ingest_secret_32_plus';
  process.env.MARKETING_CONTACT_INGEST_SECRET = marketingIngestSecret;
  process.env.WEB_ORIGIN_ALLOWLIST = origins;
  process.env.APP_PUBLIC_URL = creds.schools.a.origin;
  process.env.API_PUBLIC_URL = `http://127.0.0.1:${apiPort}`;
  process.env.API_INTERNAL_URL = `http://127.0.0.1:${apiPort}`;
  process.env.TEST_EXPOSE_RESET_TOKENS = '0';
  process.env.PLAYWRIGHT_CREDENTIALS_FILE = credFile;

  mkdirSync(join(root, '.playwright'), { recursive: true });
  writeFileSync(join(root, '.playwright', 'origins.txt'), origins, 'utf8');

  let apiChild;
  let webChild;
  let exitCode = 1;
  const cleanupProblems = [];
  try {
    console.log('Starting Nest API…');
    apiChild = start(
      process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
      ['--filter', '@myskolos/api', 'exec', 'tsx', 'src/main.ts'],
      {
        NODE_ENV: 'test',
        NODE_OPTIONS: process.env.NODE_OPTIONS?.includes('max-old-space-size')
          ? process.env.NODE_OPTIONS
          : [process.env.NODE_OPTIONS, '--max-old-space-size=4096'].filter(Boolean).join(' '),
        WEB_ORIGIN_ALLOWLIST: origins,
        APP_PUBLIC_URL: creds.schools.a.origin,
        API_PUBLIC_URL: `http://127.0.0.1:${apiPort}`,
        API_INTERNAL_URL: `http://127.0.0.1:${apiPort}`,
        TRUSTED_HOST_SUFFIX: '.localhost',
        // Labeled test adapter only — not a malware product. Production must use a real scanner.
        FILE_SCANNER: 'test_fixture',
        PRIVATE_FILE_ROOT: join(root, '.data', 'private-files-e2e'),
        MARKETING_CONTACT_INGEST_SECRET: marketingIngestSecret,
      },
    );
    await waitHttp(`http://127.0.0.1:${apiPort}/api/v1/health/live`);

    console.log('Starting Next.js…');
    webChild = start(
      process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
      // Bind loopback only — Chromium host-resolver maps *.test.localhost → 127.0.0.1.
      // Avoid -H 0.0.0.0 which made nextUrl.origin = http://0.0.0.0:port (CSRF Origin reject).
      ['--filter', '@myskolos/web', 'exec', 'next', 'dev', '-p', webPort, '-H', '127.0.0.1'],
      {
        NODE_ENV: 'development',
        API_INTERNAL_URL: `http://127.0.0.1:${apiPort}`,
        WEB_ORIGIN_ALLOWLIST: origins,
        SESSION_COOKIE_NAME: process.env.SESSION_COOKIE_NAME || 'school_session',
        PLAYWRIGHT_WEB_PORT: webPort,
        PLAYWRIGHT_BASE_URL: `http://127.0.0.1:${webPort}`,
        NEXT_PUBLIC_SERVER_URL: `http://127.0.0.1:${webPort}`,
        MARKETING_CONTACT_INGEST_SECRET: marketingIngestSecret,
        HTTPS_TRUSTED_PROXY: '0',
      },
    );
    // Bind to 127.0.0.1 — *.test.localhost still resolves to loopback for Host header
    await waitHttp(`http://127.0.0.1:${webPort}/`);
    console.log('Warming School A auth routes…');
    await warmSchoolAuthCompile(creds.schools.a.host);

    const { phased, playwrightArgs } = parseHarnessArgs(process.argv.slice(2));
    if (phased) {
      assertPhaseCoverage();
      console.log(
        `Running Playwright in ${BROWSER_E2E_PHASES.length} phases (one provision, shared servers)…`,
      );
      const failedPhases = [];
      for (let i = 0; i < BROWSER_E2E_PHASES.length; i++) {
        const phase = BROWSER_E2E_PHASES[i];
        console.log('');
        console.log(
          `========== WP-19B phase ${phase.id}/${BROWSER_E2E_PHASES.length}: ${phase.label} ==========`,
        );
        console.log(`Specs: ${phase.files.join(', ')}`);
        const pw = runPlaywright(credFile, origins, phase.files, playwrightArgs);
        const phaseExit = pw.status ?? 1;
        if (phaseExit !== 0) {
          failedPhases.push(phase.id);
          console.error(`Phase ${phase.id} FAILED (playwright exit ${phaseExit})`);
        } else {
          console.log(`Phase ${phase.id} PASSED`);
        }
      }
      console.log('');
      if (failedPhases.length > 0) {
        console.error(
          `Phased browser E2E finished with failing phase(s): ${failedPhases.join(', ')}`,
        );
        exitCode = 1;
      } else {
        console.log('Phased browser E2E: all phases passed (full WP-19B spec coverage).');
        exitCode = 0;
      }
    } else {
      console.log('Running Playwright…');
      const pw = runPlaywright(credFile, origins, [], playwrightArgs);
      exitCode = pw.status ?? 1;
    }
  } catch (err) {
    console.error('test:e2e:browser FAILED —', err instanceof Error ? err.message : String(err));
    exitCode = 1;
  } finally {
    // Each stop is independent: a failure on the web server still attempts the API.
    cleanupProblems.push(...(await stopServer(webChild, 'web')));
    cleanupProblems.push(...(await stopServer(apiChild, 'api')));
    const busy = await waitUntilPortsFree([Number(webPort), Number(apiPort)], 15_000);
    if (busy.length > 0) cleanupProblems.push(`ports still in use: ${busy.join(', ')}`);
    console.log('Cleaning browser E2E tenants…');
    await cleanupTenants();
  }
  console.log(`test:e2e:browser PLAYWRIGHT exit=${exitCode}`);
  if (cleanupProblems.length > 0) {
    console.error('test:e2e:browser HARNESS CLEANUP FAILED');
    for (const problem of cleanupProblems) console.error(`[svc] ${problem}`);
    if (exitCode === 0) exitCode = 1;
  }
  process.exit(exitCode);
}

/**
 * Controlled check of the Windows stop path. Does not provision schools or start servers.
 * A missing executable and a missing process must be reported, not treated as success.
 */
async function shutdownSelfCheck() {
  const missingExe = terminateWindowsTree(2147483646, join(root, 'taskkill-does-not-exist.exe'));
  if (missingExe.ok) {
    console.error('shutdown self-check FAILED: missing taskkill.exe was treated as success');
    return 1;
  }
  console.log(`[svc] recorded missing-executable failure: ${missingExe.detail}`);

  const sleeper = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  await new Promise((resolve, reject) => {
    sleeper.once('spawn', resolve);
    sleeper.once('error', reject);
  });
  const stopped = await stopServer(sleeper, 'self-check-sleeper');
  if (stopped.length > 0 || sleeper.exitCode == null) {
    console.error('shutdown self-check FAILED: sleeper process was not stopped');
    for (const problem of stopped) console.error(`[svc] ${problem}`);
    return 1;
  }

  const missingPid = terminateWindowsTree(2147483646);
  if (missingPid.ok) {
    console.error('shutdown self-check FAILED: missing process was treated as success');
    return 1;
  }
  console.log(`[svc] recorded missing-process failure: ${missingPid.detail}`);
  console.log('shutdown self-check PASS');
  return 0;
}

if (process.argv.includes('--shutdown-self-check')) {
  shutdownSelfCheck()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error('shutdown self-check FAILED —', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
} else {
  main();
}
