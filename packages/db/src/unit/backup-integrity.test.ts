import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import pg from 'pg';
import {
  assertNoClientBackupProof,
  attachBackupArtifact,
  checkBackupIntegrity,
  verifyBackupByIsolatedRestore,
} from '../backup-integrity.js';
import { encryptBackupBytes } from '../infrastructure-settings.js';
import { TenantAccessError } from '../errors.js';
import { applyMigrations, newId } from '../migrate.js';
import { createBackupSet, listBackupSets } from '../platform-control-centre.js';
import { hashPassword } from '../password.js';

test('backup status follows the artifact, not the client', async () => {
  if (!process.env.APP_ENCRYPTION_KEY) process.env.APP_ENCRYPTION_KEY = 'local_only_replace_with_32_byte_base64_key';
  const seal = (sql: string) => encryptBackupBytes(Buffer.from(sql), process.env.APP_ENCRYPTION_KEY ?? '');
  const probeSql = 'CREATE TABLE backup_probe (id integer primary key);\nINSERT INTO backup_probe (id) VALUES (1);\n';
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const parsed = new URL(url);
  assert.ok(['127.0.0.1', 'localhost'].includes(parsed.hostname));
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  const root = mkdtempSync(join(tmpdir(), 'myskolos-backup-'));
  const actorId = newId();
  try {
    await applyMigrations(pool, 'control');
    const passwordHash = await hashPassword('Backup-Test-Password-99!');
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',true)`,
      [actorId, `backup.actor.${Date.now()}@test.local`, passwordHash],
    );

    assert.throws(
      () => assertNoClientBackupProof({ verified: true }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'BACKUP_INVALID',
    );
    assert.throws(
      () => assertNoClientBackupProof({ sha256: 'client-supplied' }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'BACKUP_INVALID',
    );
    await assert.rejects(
      () =>
        createBackupSet(pool, {
          actorId: '',
          scope: 'control_plane',
          label: 'no-actor',
        }),
      (err: unknown) => err instanceof TenantAccessError,
    );

    const metadata = await createBackupSet(pool, {
      actorId,
      scope: 'control_plane',
      label: `meta-${Date.now()}`,
    });
    assert.equal(metadata.artifactStatus, 'metadata_only');
    assert.equal(metadata.verified, false);
    assert.equal(metadata.recoverable, false);
    await assert.rejects(
      () =>
        checkBackupIntegrity(pool, { actorId, backupId: metadata.id, backupRoot: root }),
      (err: unknown) => err instanceof TenantAccessError,
    );

    const missing = await createBackupSet(pool, {
      actorId,
      scope: 'control_plane',
      label: `missing-${Date.now()}`,
    });
    await assert.rejects(
      () =>
        attachBackupArtifact(pool, {
          actorId,
          backupId: missing.id,
          backupRoot: root,
          relativePath: 'does-not-exist.sql',
        }),
      (err: unknown) => err instanceof TenantAccessError && /missing/i.test(err.message),
    );

    const goodName = 'probe.sql';
    const goodPath = join(root, goodName);
    writeFileSync(goodPath, seal(probeSql));
    const created = await attachBackupArtifact(pool, {
      actorId,
      backupId: missing.id,
      backupRoot: root,
      relativePath: goodName,
    });
    assert.equal(created.artifactStatus, 'created');
    assert.match(created.checksumSha256, /^[a-f0-9]{64}$/);

    writeFileSync(goodPath, 'not the original bytes\n', 'utf8');
    await assert.rejects(
      () => checkBackupIntegrity(pool, { actorId, backupId: missing.id, backupRoot: root }),
      (err: unknown) => err instanceof TenantAccessError && /checksum/i.test(err.message),
    );
    const failed = (await listBackupSets(pool)).find((row) => row.id === missing.id);
    assert.equal(failed?.artifactStatus, 'integrity_failed');
    assert.equal(failed?.verified, false);
    assert.equal(failed?.recoverable, false);

    const good = await createBackupSet(pool, {
      actorId,
      scope: 'control_plane',
      label: `good-${Date.now()}`,
    });
    writeFileSync(goodPath, seal(probeSql));
    await attachBackupArtifact(pool, {
      actorId,
      backupId: good.id,
      backupRoot: root,
      relativePath: goodName,
    });
    const checked = await checkBackupIntegrity(pool, {
      actorId,
      backupId: good.id,
      backupRoot: root,
    });
    assert.equal(checked.artifactStatus, 'integrity_checked');
    const beforeRestore = (await listBackupSets(pool)).find((row) => row.id === good.id);
    assert.equal(beforeRestore?.recoverable, false);

    await assert.rejects(
      () =>
        verifyBackupByIsolatedRestore(pool, {
          actorId,
          backupId: metadata.id,
          backupRoot: root,
          adminDatabaseUrl: url,
        }),
      (err: unknown) => err instanceof TenantAccessError && /integrity check/i.test(err.message),
    );

    const restored = await verifyBackupByIsolatedRestore(pool, {
      actorId,
      backupId: good.id,
      backupRoot: root,
      adminDatabaseUrl: url,
    });
    assert.equal(restored.artifactStatus, 'restore_verified');
    assert.ok(restored.publicTableCount >= 1);
    assert.ok(restored.restoreTarget.startsWith('myskolos_restore_test_'));
    const after = (await listBackupSets(pool)).find((row) => row.id === good.id);
    assert.equal(after?.artifactStatus, 'restore_verified');
    assert.equal(after?.verified, true);
    assert.equal(after?.recoverable, true);

    const stillThere = await pool.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [
      restored.restoreTarget,
    ]);
    assert.equal(stillThere.rowCount, 0);

    await assert.rejects(
      () =>
        pool.query(`UPDATE platform_backup_sets SET verified = true, artifact_status = 'created' WHERE id = $1`, [
          metadata.id,
        ]),
      /platform_backup_sets_verified_means_restore|check constraint/i,
    );

    const plainSet = await createBackupSet(pool, { actorId, scope: 'control_plane', label: `plain-${Date.now()}` });
    writeFileSync(join(root, 'plain.sql'), probeSql, 'utf8');
    await assert.rejects(
      () => attachBackupArtifact(pool, { actorId, backupId: plainSet.id, backupRoot: root, relativePath: 'plain.sql' }),
      (err: unknown) => err instanceof TenantAccessError && /plaintext/i.test(err.message),
    );

    const events = await pool.query(
      `SELECT action, outcome FROM audit_events
       WHERE actor_id = $1 AND action LIKE 'platform.backup.%'
       ORDER BY created_at`,
      [actorId],
    );
    const actions = events.rows.map((row) => String(row.action));
    assert.ok(actions.includes('platform.backup.artifact_created'));
    assert.ok(actions.includes('platform.backup.integrity_checked'));
    assert.ok(actions.includes('platform.backup.restore_verified'));
  } finally {
    rmSync(root, { recursive: true, force: true });
    await pool.end();
  }
});
