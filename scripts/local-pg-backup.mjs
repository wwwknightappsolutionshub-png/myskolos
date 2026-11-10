/**
 * LOCAL-ONLY PostgreSQL logical backup helper (Phase 3 Target A rehearsal aid).
 *
 * - Default: dumps control DB from CONTROL_DATABASE_URL.
 * - `--all-registered`: control DB + every `tenants.db_name` from the control plane.
 * - Writes an encrypted artifact under `.data/local-backups/`. Plain SQL is not kept.
 * - Fail-closed: missing key, dump failure, or a checksum mismatch aborts. A failed run does not delete the previous successful backup.
 *
 * Usage:
 *   node scripts/local-pg-backup.mjs
 *   node scripts/local-pg-backup.mjs --all-registered
 *   node scripts/local-pg-backup.mjs --databases school_control
 *   node scripts/local-pg-backup.mjs --dry-run
 *   node scripts/local-pg-backup.mjs --all-registered --dry-run
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptBackupBytes, encryptBackupBytes } from './backup-envelope.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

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
  const out = { databases: [], dryRun: false, help: false, allRegistered: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--all-registered') out.allRegistered = true;
    else if (a === '--databases') {
      const v = argv[++i];
      if (!v) throw new Error('--databases requires a comma-separated list');
      out.databases = v.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return out;
}

function resolvePgBin(baseName) {
  const envKey = baseName === 'pg_dump' ? 'PG_DUMP_PATH' : baseName === 'psql' ? 'PSQL_PATH' : null;
  if (envKey) {
    const fromEnv = process.env[envKey];
    if (fromEnv && existsSync(fromEnv)) return fromEnv;
  }
  const candidates = [
    `C:\\Program Files\\PostgreSQL\\17\\bin\\${baseName}.exe`,
    `C:\\Program Files\\PostgreSQL\\16\\bin\\${baseName}.exe`,
    `C:\\Program Files\\PostgreSQL\\15\\bin\\${baseName}.exe`,
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return baseName;
}

function databaseNameFromUrl(url) {
  const u = new URL(url);
  const name = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!name) throw new Error('CONTROL_DATABASE_URL has no database name');
  return name;
}

function sha256File(path) {
  const hash = createHash('sha256');
  hash.update(readFileSync(path));
  return hash.digest('hex');
}

function redact(text) {
  return String(text || '').replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]');
}

function writeManifest(outDir, manifest) {
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

export function retentionDirs(entries, retentionDays, now = Date.now()) {
  const successful = entries.filter((entry) => entry.ok);
  if (!successful.length) return [];
  const newest = Math.max(...successful.map((entry) => entry.mtimeMs));
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  return successful.filter((entry) => entry.mtimeMs < cutoff && entry.mtimeMs !== newest).map((entry) => entry.name);
}

function requireEncryptionKey() {
  const key = process.env.APP_ENCRYPTION_KEY?.trim() ?? '';
  if (key.length < 16) {
    throw new Error('APP_ENCRYPTION_KEY is not configured');
  }
  return key;
}

function applyRetention(backupRoot, keepDir) {
  if (!existsSync(backupRoot)) return [];
  const entries = readdirSync(backupRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = join(backupRoot, entry.name);
      let ok = false;
      const manifestPath = join(dir, 'manifest.json');
      if (existsSync(manifestPath)) {
        try {
          ok = JSON.parse(readFileSync(manifestPath, 'utf8')).ok === true;
        } catch {
          ok = false;
        }
      }
      return { name: dir, mtimeMs: statSync(dir).mtimeMs, ok };
    });
  const doomed = retentionDirs(entries, 30).filter((dir) => dir !== keepDir);
  for (const dir of doomed) rmSync(dir, { recursive: true, force: true });
  return doomed;
}

function listRegisteredSchoolDbNames(controlUrl) {
  const psql = resolvePgBin('psql');
  const r = spawnSync(
    psql,
    [
      '--dbname',
      controlUrl,
      '--tuples-only',
      '--no-align',
      '--command',
      `SELECT db_name FROM tenants WHERE db_name IS NOT NULL AND db_name <> '' ORDER BY db_name`,
    ],
    { encoding: 'utf8', shell: false },
  );
  if (r.status !== 0) {
    throw new Error(`psql tenant listing failed: ${r.stderr || r.stdout || `exit ${r.status}`}`);
  }
  return String(r.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function uniqueValidDbNames(names) {
  const out = [];
  const seen = new Set();
  for (const db of names) {
    if (!/^[A-Za-z0-9_]+$/.test(db)) {
      throw new Error(`invalid database name ${db}`);
    }
    if (seen.has(db)) continue;
    seen.add(db);
    out.push(db);
  }
  return out;
}

function main() {
  loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`LOCAL-ONLY backup. Not production OD-06 / Contabo evidence.
Usage: node scripts/local-pg-backup.mjs [--all-registered] [--databases db1,db2] [--dry-run]
  --all-registered  dump control DB + every tenants.db_name from control plane`);
    process.exit(0);
  }

  const controlUrl = process.env.CONTROL_DATABASE_URL;
  if (!controlUrl) {
    console.error('FAIL: CONTROL_DATABASE_URL missing');
    process.exit(1);
  }
  let encryptionKey;
  try {
    encryptionKey = requireEncryptionKey();
  } catch (err) {
    console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  const defaultDb = databaseNameFromUrl(controlUrl);
  let databases;
  if (args.databases.length) {
    databases = uniqueValidDbNames(args.databases);
  } else if (args.allRegistered) {
    const schoolDbs = listRegisteredSchoolDbNames(controlUrl);
    databases = uniqueValidDbNames([defaultDb, ...schoolDbs]);
  } else {
    databases = [defaultDb];
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = join(root, '.data', 'local-backups', `backup-${stamp}`);
  const pgDump = resolvePgBin('pg_dump');

  if (args.dryRun) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          dryRun: true,
          pgDump,
          allRegistered: args.allRegistered,
          databases,
          outDir,
          note: 'LOCAL ONLY — a real run encrypts the dump and deletes the temporary plaintext. Not off-host recovery.',
          privateFiles: 'NOT included — PRIVATE_FILE_ROOT inventory is separate and local-only',
        },
        null,
        2,
      ),
    );
    return;
  }

  mkdirSync(outDir, { recursive: true });
  const artifacts = [];
  const scratch = mkdtempSync(join(tmpdir(), 'myskolos-dump-'));

  try {
  for (const db of databases) {
    const plainFile = join(scratch, `${db}.sql`);
    const r = spawnSync(
      pgDump,
      [
        '--dbname',
        controlUrl.replace(/\/[^/?]+(\?|$)/, `/${db}$1`),
        '--no-owner',
        '--no-acl',
        '--format=plain',
        '--file',
        plainFile,
      ],
      { encoding: 'utf8', shell: false },
    );
    if (r.status !== 0 || !existsSync(plainFile) || statSync(plainFile).size <= 0) {
      writeManifest(outDir, {
        ok: false,
        createdAt: new Date().toISOString(),
        classification: 'local_only',
        artifactStatus: 'failed',
        encrypted: false,
        restoreVerified: false,
        offHostDisasterRecovery: false,
        database: db,
        note: 'pg_dump failed or the file is empty. The previous successful backup was left in place.',
      });
      console.error(`FAIL: pg_dump ${db} exited ${r.status}`);
      console.error(redact(r.stderr || r.stdout || ''));
      console.error(`manifest: ${outDir}`);
      throw new Error(`pg_dump ${db} failed`);
    }
    const plain = readFileSync(plainFile);
    const plainSha = createHash('sha256').update(plain).digest('hex');
    const encrypted = encryptBackupBytes(plain, encryptionKey);
    const again = decryptBackupBytes(encrypted, encryptionKey);
    const againSha = createHash('sha256').update(again).digest('hex');
    if (againSha !== plainSha || encrypted.subarray(0, 4).toString() !== 'MSBK') {
      writeManifest(outDir, {
        ok: false,
        createdAt: new Date().toISOString(),
        classification: 'local_only',
        artifactStatus: 'integrity_failed',
        encrypted: false,
        restoreVerified: false,
        offHostDisasterRecovery: false,
        database: db,
        note: 'The encrypted artifact did not decrypt to the dump that was just created.',
      });
      throw new Error(`encrypted artifact for ${db} did not verify`);
    }
    const sealedName = `${db}.sql.msbk`;
    const sealedPath = join(outDir, sealedName);
    writeFileSync(sealedPath, encrypted);
    const first = sha256File(sealedPath);
    const second = sha256File(sealedPath);
    if (first !== second) {
      writeManifest(outDir, {
        ok: false,
        createdAt: new Date().toISOString(),
        classification: 'local_only',
        artifactStatus: 'integrity_failed',
        restoreVerified: false,
        offHostDisasterRecovery: false,
        database: db,
      });
      console.error(`FAIL: checksum changed while reading ${db}`);
      throw new Error(`checksum changed while reading ${db}`);
    }
    artifacts.push({
      database: db,
      file: sealedName,
      bytes: statSync(sealedPath).size,
      sha256: first,
      plainSha256: plainSha,
      artifactStatus: 'integrity_checked',
      encrypted: true,
      restoreVerified: false,
    });
  }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  const privateRoot = process.env.PRIVATE_FILE_ROOT || join(root, '.data', 'private-files');
  let privateFileNote = 'PRIVATE_FILE_ROOT not present locally';
  if (existsSync(privateRoot)) {
    privateFileNote =
      'PRIVATE_FILE_ROOT present locally — NOT copied into this backup set (Contabo object sync BLOCKED until storage product/keys)';
  }

  const manifest = {
    ok: true,
    createdAt: new Date().toISOString(),
    classification: 'local_only',
    scope: args.allRegistered ? 'local-control-plus-registered-tenants' : 'local-dev-only',
    artifactStatus: 'integrity_checked',
    restoreVerified: false,
    offHostDisasterRecovery: false,
    retentionDays: 30,
    encrypted: true,
    plaintextRemoved: true,
    retentionEnforced: true,
    warning:
      'Encrypted local backup. A checksum is not off-host disaster recovery. Tenant PC copies are not platform DR. Do not treat as RPO/RTO evidence. Backups older than 30 days are removed except the newest successful set.',
    allRegistered: args.allRegistered,
    hostHint: 'CONTROL_DATABASE_URL host (redacted)',
    databases,
    privateFiles: privateFileNote,
    artifacts,
    files: readdirSync(outDir).filter((name) => name !== 'manifest.json'),
  };
  if (readdirSync(outDir).some((name) => name.endsWith('.sql'))) {
    throw new Error('A plaintext dump was left in the backup directory');
  }
  const removed = applyRetention(join(root, '.data', 'local-backups'), outDir);
  writeManifest(outDir, manifest);
  console.log(`BACKUP_JSON ${JSON.stringify({ ok: true, outDir, retentionRemoved: removed.length })}`);
}

if (process.argv[1] && basename(process.argv[1]) === 'local-pg-backup.mjs') {
  try {
    main();
  } catch (err) {
    console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
