import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { TenantAccessError } from '../errors.js';
import {
  decryptBackupBytes,
  encryptBackupBytes,
  listInfrastructureSettings,
  recordAlertTest,
  recordWorkerHeartbeat,
  readWorkerHeartbeat,
  retentionCandidates,
  rollbackInfrastructureSetting,
  saveInfrastructureSetting,
  transferEncryptedBackup,
  validateInfraPublic,
  verifyInfrastructureSetting,
} from '../infrastructure-settings.js';

test('infrastructure validation rejects wildcards and forged domains', () => {
  assert.throws(
    () => validateInfraPublic('network_egress', { allow: ['*'] }),
    (err: unknown) => err instanceof TenantAccessError,
  );
  assert.throws(
    () => validateInfraPublic('dns', { primaryDomain: 'not a domain' }),
    (err: unknown) => err instanceof TenantAccessError,
  );
  assert.throws(
    () => validateInfraPublic('backup_destination', { mode: 'https', endpoint: 'http://example.test', retentionDays: 30 }),
    (err: unknown) => err instanceof TenantAccessError,
  );
});

test('retention keeps the newest file and encryption round-trips', async () => {
  const expired = retentionCandidates(
    [
      { name: 'old', ageDays: 40 },
      { name: 'newest', ageDays: 1 },
      { name: 'also-old', ageDays: 31 },
    ],
    30,
  );
  assert.deepEqual(expired.map((file) => file.name), ['old', 'also-old']);
  const key = 'local_only_replace_with_32_byte_base64_key';
  const plain = Buffer.from('backup-bytes');
  const encrypted = encryptBackupBytes(plain, key);
  assert.notEqual(encrypted.includes(plain), true);
  assert.deepEqual(decryptBackupBytes(encrypted, key), plain);
  assert.throws(() => decryptBackupBytes(Buffer.from('nope'), key));
  const accepted = await transferEncryptedBackup('https://backup.example.test/object', encrypted, async () => ({ ok: true }));
  const rejected = await transferEncryptedBackup('https://backup.example.test/object', encrypted, async () => ({ ok: false }));
  assert.equal(accepted, true);
  assert.equal(rejected, false);
  await assert.rejects(() => transferEncryptedBackup('http://example.test/object', encrypted, async () => ({ ok: true })));
});

test('saved infrastructure settings are not treated as connected', async () => {
  process.env.APP_ENCRYPTION_KEY = 'local_only_replace_with_32_byte_base64_key';
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const parsed = new URL(url);
  assert.ok(['127.0.0.1', 'localhost'].includes(parsed.hostname));
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  const actorId = newId();
  try {
    await applyMigrations(pool, 'control');
    const saved = await saveInfrastructureSetting(pool, {
      actorId,
      key: 'hosting',
      publicConfig: { provider: 'Contabo', region: 'UK' },
    });
    assert.equal(saved.status, 'saved');
    assert.equal(saved.offHostRecoveryVerified, false);
    const verified = await verifyInfrastructureSetting(pool, { actorId, key: 'hosting' });
    assert.equal(verified.status, 'awaiting_external');

    const dns = await saveInfrastructureSetting(pool, {
      actorId,
      key: 'dns',
      publicConfig: { primaryDomain: 'example.test' },
    });
    assert.equal(dns.status, 'saved');
    const token = String((dns.publicConfig as { verificationToken: string }).verificationToken);
    const matched = await verifyInfrastructureSetting(pool, {
      actorId,
      key: 'dns',
      lookupTxt: async () => [token],
    });
    assert.equal(matched.status, 'connection_verified');
    assert.equal(matched.dnsTokenMatched, true);
    const missed = await verifyInfrastructureSetting(pool, {
      actorId,
      key: 'dns',
      lookupTxt: async () => ['other'],
    });
    assert.equal(missed.status, 'awaiting_external');

    await saveInfrastructureSetting(pool, {
      actorId,
      key: 'hosting',
      publicConfig: { provider: 'Other', region: 'UK' },
    });
    const rolled = await rollbackInfrastructureSetting(pool, { actorId, key: 'hosting' });
    assert.equal((rolled.publicConfig as { provider: string }).provider, 'Contabo');

    const secret = await saveInfrastructureSetting(pool, {
      actorId,
      key: 'backup_destination',
      publicConfig: { mode: 'https', endpoint: 'https://backup.example.test', retentionDays: 30 },
      secret: 'owner-supplied-secret',
    });
    assert.equal(secret.secretConfigured, true);
    assert.equal(JSON.stringify(secret).includes('owner-supplied-secret'), false);
    const unreachable = await verifyInfrastructureSetting(pool, {
      actorId,
      key: 'backup_destination',
      probeUrl: async () => false,
    });
    assert.equal(unreachable.status, 'awaiting_external');
    assert.equal(unreachable.offHostRecoveryVerified, false);

    const local = await saveInfrastructureSetting(pool, {
      actorId,
      key: 'secrets_adapter',
      publicConfig: { mode: 'local_sealed' },
    });
    assert.equal(local.status, 'saved');
    const sealed = await verifyInfrastructureSetting(pool, { actorId, key: 'secrets_adapter' });
    assert.equal(sealed.status, 'operational');

    await saveInfrastructureSetting(pool, {
      actorId,
      key: 'monitoring',
      publicConfig: { destination: 'unset', backupAgeHours: null },
    });
    const alert = await recordAlertTest(pool, actorId, {
      delivered: false,
      detail: 'fixture — no SMTP',
      channel: 'none',
    });
    assert.equal(alert.delivered, false);

    await assert.rejects(
      () => saveInfrastructureSetting(pool, { actorId: '', key: 'hosting', publicConfig: { provider: 'A', region: 'B' } }),
      (err: unknown) => err instanceof TenantAccessError,
    );

    await recordWorkerHeartbeat(pool, 'test');
    const beat = await readWorkerHeartbeat(pool);
    assert.equal(beat.state, 'ok');
    const listed = await listInfrastructureSettings(pool);
    assert.equal(listed.length, 6);
    assert.equal(listed.some((row) => JSON.stringify(row).includes('owner-supplied-secret')), false);
  } finally {
    await pool.end();
  }
});
