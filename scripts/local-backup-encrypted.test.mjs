/**
 * Encrypted local backup workflow. Uses a throwaway database, never school_control.
 * Run: node --test scripts/local-backup-encrypted.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { retentionDirs } from './local-pg-backup.mjs';
import { encryptBackupBytes } from './backup-envelope.mjs';

const root = join(import.meta.dirname, '..');
const backupScript = join(root, 'scripts', 'local-pg-backup.mjs');
const restoreScript = join(root, 'scripts', 'local-pg-restore-isolated.mjs');

function loadDotEnv() {
  const file = join(root, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const i = trimmed.indexOf('=');
    if (i < 0) continue;
    const key = trimmed.slice(0, i);
    if (!(key in process.env)) process.env[key] = trimmed.slice(i + 1);
  }
}

function psqlBin() {
  const candidate = 'C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe';
  return existsSync(candidate) ? candidate : 'psql';
}

function psql(url, sql) {
  return spawnSync(psqlBin(), ['--dbname', url, '-v', 'ON_ERROR_STOP=1', '-c', sql], {
    encoding: 'utf8',
    shell: false,
  });
}

test('retention keeps the newest successful backup', () => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const removed = retentionDirs(
    [
      { name: 'old', mtimeMs: now - 40 * day, ok: true },
      { name: 'newest-old', mtimeMs: now - 31 * day, ok: true },
      { name: 'recent', mtimeMs: now - 2 * day, ok: true },
      { name: 'failed', mtimeMs: now - 90 * day, ok: false },
    ],
    30,
    now,
  );
  assert.deepEqual(removed, ['old', 'newest-old']);
});

test('the dump workflow encrypts, restores, and refuses plaintext or a bad key', () => {
  loadDotEnv();
  const control = process.env.CONTROL_DATABASE_URL;
  const key = process.env.APP_ENCRYPTION_KEY;
  assert.ok(control, 'CONTROL_DATABASE_URL is required');
  assert.ok(key && key.length >= 16, 'APP_ENCRYPTION_KEY is required');
  const host = new URL(control).hostname;
  assert.ok(['127.0.0.1', 'localhost'].includes(host));
  const maint = control.replace(/\/[^/?]+(\?|$)/, '/postgres$1');
  const stamp = Date.now().toString(36);
  const source = `myskolos_backup_fixture_${stamp}`;
  const created = psql(maint, `CREATE DATABASE "${source}"`);
  assert.equal(created.status, 0, created.stderr || created.stdout);
  const sourceUrl = control.replace(/\/[^/?]+(\?|$)/, `/${source}$1`);
  try {
    const seeded = psql(sourceUrl, 'CREATE TABLE probe (id integer primary key); INSERT INTO probe (id) VALUES (7);');
    assert.equal(seeded.status, 0, seeded.stderr || seeded.stdout);

    const keeper = join(root, '.data', 'local-backups', `backup-keeper-${stamp}`);
    mkdirSync(keeper, { recursive: true });
    writeFileSync(join(keeper, 'manifest.json'), '{"ok":true}\n');
    writeFileSync(join(keeper, 'keep.txt'), 'keep');

    const dumped = spawnSync(process.execPath, [backupScript, '--databases', source], { encoding: 'utf8' });
    assert.equal(dumped.status, 0, dumped.stderr || dumped.stdout);
    const marker = dumped.stdout.split('\n').find((line) => line.startsWith('BACKUP_JSON '));
    assert.ok(marker, dumped.stdout);
    const summary = JSON.parse(marker.slice('BACKUP_JSON '.length));
    const outDir = summary.outDir;
    const names = readdirSync(outDir);
    assert.equal(names.some((name) => name.endsWith('.sql')), false);
    assert.ok(names.includes(`${source}.sql.msbk`));
    const sealed = readFileSync(join(outDir, `${source}.sql.msbk`));
    assert.equal(sealed.subarray(0, 4).toString(), 'MSBK');
    assert.equal(existsSync(join(keeper, 'keep.txt')), true);

    const restored = spawnSync(process.execPath, [restoreScript, '--dump', join(outDir, `${source}.sql.msbk`)], {
      encoding: 'utf8',
    });
    assert.equal(restored.status, 0, restored.stderr || restored.stdout);
    assert.match(restored.stdout, /"ok": true/);
    assert.match(restored.stdout, /cleanup": "dropped"/);
    assert.equal(restored.stdout.includes(key), false);

    const wrong = spawnSync(process.execPath, [restoreScript, '--dump', join(outDir, `${source}.sql.msbk`)], {
      encoding: 'utf8',
      env: { ...process.env, APP_ENCRYPTION_KEY: 'different-local-key-value' },
    });
    assert.notEqual(wrong.status, 0);
    assert.match(`${wrong.stdout}${wrong.stderr}`, /could not be opened/);

    const corruptPath = join(outDir, 'corrupt.sql.msbk');
    const corrupt = Buffer.from(sealed);
    corrupt[corrupt.length - 1] ^= 0xff;
    writeFileSync(corruptPath, corrupt);
    const broken = spawnSync(process.execPath, [restoreScript, '--dump', corruptPath], { encoding: 'utf8' });
    assert.notEqual(broken.status, 0);
    assert.match(`${broken.stdout}${broken.stderr}`, /could not be opened/);

    const plainPath = join(outDir, 'plain.sql');
    writeFileSync(plainPath, 'CREATE TABLE leftover (id int);\n');
    const refused = spawnSync(process.execPath, [restoreScript, '--dump', plainPath], { encoding: 'utf8' });
    assert.notEqual(refused.status, 0);
    assert.match(`${refused.stdout}${refused.stderr}`, /plaintext dumps are not accepted/);
    rmSync(plainPath, { force: true });

    const missingKey = spawnSync(process.execPath, [backupScript, '--databases', source], {
      encoding: 'utf8',
      env: { ...process.env, APP_ENCRYPTION_KEY: '' },
    });
    assert.notEqual(missingKey.status, 0);
    assert.match(`${missingKey.stdout}${missingKey.stderr}`, /APP_ENCRYPTION_KEY is not configured/);
    assert.equal(existsSync(join(outDir, `${source}.sql.msbk`)), true);

    const badPath = join(outDir, 'bad.sql.msbk');
    writeFileSync(badPath, encryptBackupBytes(Buffer.from('THIS IS NOT SQL;\n'), key));
    const failedRestore = spawnSync(process.execPath, [restoreScript, '--dump', badPath], { encoding: 'utf8' });
    assert.notEqual(failedRestore.status, 0);
    assert.match(`${failedRestore.stdout}${failedRestore.stderr}`, /dropped/);
    assert.equal(existsSync(badPath), true);
  } finally {
    psql(maint, `DROP DATABASE IF EXISTS "${source}" WITH (FORCE)`);
  }
});

test('a short encryption key is refused before any ciphertext is produced', () => {
  assert.throws(() => encryptBackupBytes(Buffer.from('synthetic'), 'short'), /APP_ENCRYPTION_KEY is not configured/);
});
