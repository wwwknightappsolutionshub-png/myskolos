/**
 * Failure behaviour of the local backup helper. Does not dump or restore a database.
 * Run: node --test scripts/local-backup-failure.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./local-pg-backup.mjs', import.meta.url));

test('a failed dump does not write a successful manifest', () => {
  const result = spawnSync(process.execPath, [script, '--databases', 'nosuch_myskolos_backup_db'], {
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  const combined = `${result.stdout || ''}${result.stderr || ''}`;
  assert.equal(combined.includes('postgres://'), false);
  assert.match(combined, /FAIL/);
  const manifestLine = combined.match(/manifest: (.+)/);
  assert.ok(manifestLine?.[1]);
  const manifest = JSON.parse(readFileSync(join(manifestLine[1].trim(), 'manifest.json'), 'utf8'));
  assert.equal(manifest.ok, false);
  assert.equal(manifest.restoreVerified, false);
  assert.equal(manifest.offHostDisasterRecovery, false);
  rmSync(manifestLine[1].trim(), { recursive: true, force: true });
});
