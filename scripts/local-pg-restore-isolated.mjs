/**
 * LOCAL-ONLY isolated restore helper.
 *
 * Restores a plain SQL dump into a NEW database whose name MUST start with
 * `myskolos_restore_test_`. Refuses known active / system / production-like names.
 * Never targets school_control, postgres, template*, or arbitrary school DBs.
 *
 * Usage:
 *   node scripts/local-pg-restore-isolated.mjs --dump .data/local-backups/.../school_control.sql
 *   node scripts/local-pg-restore-isolated.mjs --dump path.sql --target myskolos_restore_test_demo --keep
 *   node scripts/local-pg-restore-isolated.mjs --dump path.sql --dry-run
 *
 * After a successful restore verification, drops the target unless --keep is set.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptBackupBytes } from './backup-envelope.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RESTORE_TARGET_PREFIX = 'myskolos_restore_test_';

/** Names that must never be restore targets (active control / system / templates). */
export const FORBIDDEN_RESTORE_TARGETS = new Set([
  'postgres',
  'template0',
  'template1',
  'school_control',
]);

export function assertSafeRestoreTarget(name) {
  if (!name || typeof name !== 'string') {
    throw new Error('target database name required');
  }
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error(`invalid target name: ${name}`);
  }
  if (FORBIDDEN_RESTORE_TARGETS.has(name.toLowerCase())) {
    throw new Error(`refusing restore into protected database: ${name}`);
  }
  if (!name.startsWith(RESTORE_TARGET_PREFIX)) {
    throw new Error(
      `refusing restore: target must start with ${RESTORE_TARGET_PREFIX} (got ${name})`,
    );
  }
  return name;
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

function parseArgs(argv) {
  const out = { dump: null, target: null, keep: false, dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--keep') out.keep = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--dump') {
      out.dump = argv[++i];
      if (!out.dump) throw new Error('--dump requires a path');
    } else if (a === '--target') {
      out.target = argv[++i];
      if (!out.target) throw new Error('--target requires a name');
    }
  }
  return out;
}

function resolveBin(base) {
  const envKey = base === 'psql' ? 'PSQL_PATH' : 'PG_DUMP_PATH';
  const fromEnv = process.env[envKey];
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const candidates = [
    `C:\\Program Files\\PostgreSQL\\17\\bin\\${base}.exe`,
    `C:\\Program Files\\PostgreSQL\\16\\bin\\${base}.exe`,
    `C:\\Program Files\\PostgreSQL\\15\\bin\\${base}.exe`,
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return base;
}

function adminUrl() {
  const url = process.env.LOCAL_PG_ADMIN_URL || process.env.CONTROL_DATABASE_URL;
  if (!url) throw new Error('LOCAL_PG_ADMIN_URL or CONTROL_DATABASE_URL required');
  // Connect to maintenance DB for CREATE/DROP DATABASE
  return url.replace(/\/[^/?]+(\?|$)/, '/postgres$1');
}

function runPsql(psql, url, sql, extraArgs = []) {
  const r = spawnSync(psql, ['--dbname', url, '-v', 'ON_ERROR_STOP=1', '-c', sql, ...extraArgs], {
    encoding: 'utf8',
    shell: false,
  });
  return r;
}

function runPsqlFile(psql, url, file) {
  return spawnSync(psql, ['--dbname', url, '-v', 'ON_ERROR_STOP=1', '-f', file], {
    encoding: 'utf8',
    shell: false,
  });
}

function main() {
  loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`LOCAL-ONLY isolated restore. Refuses school_control and non-prefix targets.
Usage: node scripts/local-pg-restore-isolated.mjs --dump path.sql [--target ${RESTORE_TARGET_PREFIX}<id>] [--keep] [--dry-run]`);
    process.exit(0);
  }
  if (!args.dump) {
    console.error('FAIL: --dump required');
    process.exit(1);
  }
  const dumpPath = args.dump.startsWith('.') || args.dump.includes(':') || args.dump.startsWith('/')
    ? (existsSync(args.dump) ? args.dump : join(root, args.dump))
    : join(root, args.dump);
  if (!existsSync(dumpPath)) {
    console.error(`FAIL: dump not found: ${dumpPath}`);
    process.exit(1);
  }
  if (statSync(dumpPath).size <= 0) {
    console.error('FAIL: empty dump file');
    process.exit(1);
  }

  const stamp = Date.now().toString(36);
  const target = assertSafeRestoreTarget(
    args.target || `${RESTORE_TARGET_PREFIX}${stamp}`,
  );
  const psql = resolveBin('psql');
  const maint = adminUrl();
  const targetUrl = maint.replace(/\/postgres(\?|$)/, `/${target}$1`);

  if (args.dryRun) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          dryRun: true,
          dump: dumpPath,
          target,
          wouldDropAfter: !args.keep,
          note: 'LOCAL ONLY — not production recovery evidence',
        },
        null,
        2,
      ),
    );
    return;
  }

  // Refuse if target already exists (avoid overwrite)
  const existsCheck = runPsql(
    psql,
    maint,
    `SELECT 1 FROM pg_database WHERE datname = '${target.replace(/'/g, "''")}'`,
  );
  if (existsCheck.status !== 0) {
    console.error(`FAIL: cannot query pg_database: ${existsCheck.stderr || existsCheck.stdout}`);
    process.exit(1);
  }
  if ((existsCheck.stdout || '').includes('1')) {
    console.error(`FAIL: target database already exists: ${target}`);
    process.exit(1);
  }

  const key = process.env.APP_ENCRYPTION_KEY?.trim() ?? '';
  if (key.length < 16) {
    console.error('FAIL: APP_ENCRYPTION_KEY is not configured');
    process.exit(1);
  }
  const sealed = readFileSync(dumpPath);
  if (sealed.subarray(0, 4).toString() !== 'MSBK') {
    console.error('FAIL: plaintext dumps are not accepted');
    process.exit(1);
  }
  let plain;
  try {
    plain = decryptBackupBytes(sealed, key);
  } catch {
    console.error('FAIL: the encrypted backup could not be opened with the configured key');
    process.exit(1);
  }
  const scratch = mkdtempSync(join(tmpdir(), 'myskolos-restore-'));
  const plainPath = join(scratch, 'restore.sql');
  writeFileSync(plainPath, plain);

  const create = runPsql(psql, maint, `CREATE DATABASE "${target}"`);
  if (create.status !== 0) {
    rmSync(scratch, { recursive: true, force: true });
    console.error(`FAIL: CREATE DATABASE: ${create.stderr || create.stdout}`);
    process.exit(1);
  }

  let restoreOk = false;
  try {
    const restore = runPsqlFile(psql, targetUrl, plainPath);
    if (restore.status !== 0) {
      console.error(`FAIL: restore exited ${restore.status}`);
      console.error(String(restore.stderr || restore.stdout || '').replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]'));
      throw new Error('isolated restore failed');
    }
    const verify = runPsql(psql, targetUrl, 'SELECT current_database() AS db, COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = \'public\'');
    if (verify.status !== 0) {
      console.error(`FAIL: verify query: ${verify.stderr || verify.stdout}`);
      throw new Error('isolated restore verification query failed');
    }
    restoreOk = true;
    console.log(
      JSON.stringify(
        {
          ok: true,
          dump: basename(dumpPath),
          target,
          verifyStdout: (verify.stdout || '').trim(),
          activeControlUntouched: true,
          note: 'Isolated local restore only — not production OD-06 recovery proof',
        },
        null,
        2,
      ),
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    if (!args.keep) {
      // Terminate backends then drop
      runPsql(
        psql,
        maint,
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${target.replace(/'/g, "''")}' AND pid <> pg_backend_pid()`,
      );
      const drop = runPsql(psql, maint, `DROP DATABASE IF EXISTS "${target}"`);
      if (drop.status !== 0) {
        console.error(`WARN: could not drop isolated DB ${target}: ${drop.stderr || drop.stdout}`);
        process.exit(restoreOk ? 0 : 1);
      }
      console.log(JSON.stringify({ cleanup: 'dropped', target }, null, 2));
    } else {
      console.log(JSON.stringify({ cleanup: 'kept', target }, null, 2));
    }
  }
}

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url).replace(/\\/g, '/').endsWith(
    process.argv[1].replace(/\\/g, '/').split('/').slice(-2).join('/'),
  );

// Always run when invoked as node scripts/local-pg-restore-isolated.mjs
if (process.argv[1] && basename(process.argv[1]) === 'local-pg-restore-isolated.mjs') {
  try {
    main();
  } catch (err) {
    console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
