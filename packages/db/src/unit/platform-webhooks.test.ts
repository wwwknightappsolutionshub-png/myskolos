import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { hashPassword } from '../password.js';
import { TenantAccessError } from '../errors.js';
import {
  listPlatformWebhookEndpoints,
  listPlatformWebhookDeliveries,
  upsertPlatformWebhookEndpoint,
  testPlatformWebhookEndpoint,
  PLATFORM_WEBHOOK_EVENT_TYPES,
} from '../platform-webhooks.js';

const KEY = process.env.APP_ENCRYPTION_KEY ?? 'local_only_replace_with_32_byte_base64_key';

test('platform webhooks: migration + upsert list and lab target guard', async () => {
  const previousKey = process.env.APP_ENCRYPTION_KEY;
  process.env.APP_ENCRYPTION_KEY = KEY;
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const reg = await pool.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'platform_webhook_endpoints'`,
    );
    assert.equal(reg.rowCount, 1);

    const actorId = newId();
    const stamp = Date.now();
    const ins = await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false) RETURNING id`,
      [actorId, `hooks.${stamp}@test.local`, await hashPassword('Hook-Test-99!')],
    );
    assert.equal(ins.rowCount, 1);
    assert.equal(String(ins.rows[0]?.id), actorId);
    const code = `lab_hook_${stamp}`;

    const ep = await upsertPlatformWebhookEndpoint(pool, {
      actorId,
      code,
      label: 'Lab hook',
      targetUrl: 'http://127.0.0.1:9/nope',
      eventTypes: ['platform.ping'],
      status: 'enabled',
      signingSecret: 'test-secret',
    });
    assert.equal(ep.code, code);
    assert.ok(ep.signingSecretConfigured);

    const list = await listPlatformWebhookEndpoints(pool);
    assert.ok(list.some((e) => e.id === ep.id));

    await assert.rejects(
      () =>
        upsertPlatformWebhookEndpoint(pool, {
          actorId,
          code: `bad_${stamp}`,
          label: 'Blocked',
          targetUrl: 'https://example.com/hook',
          eventTypes: ['platform.ping'],
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'WEBHOOK_TARGET_BLOCKED',
    );
    await assert.rejects(
      () =>
        upsertPlatformWebhookEndpoint(pool, {
          actorId,
          code: `file_${stamp}`,
          label: 'File',
          targetUrl: 'file:///etc/passwd',
          eventTypes: ['platform.ping'],
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'WEBHOOK_URL_INVALID',
    );
    await assert.rejects(
      () =>
        upsertPlatformWebhookEndpoint(pool, {
          actorId,
          code: `meta_${stamp}`,
          label: 'Metadata',
          targetUrl: 'http://169.254.169.254/latest/meta-data',
          eventTypes: ['platform.ping'],
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'WEBHOOK_TARGET_BLOCKED',
    );
    await assert.rejects(
      () =>
        upsertPlatformWebhookEndpoint(pool, {
          actorId,
          code: `user_${stamp}`,
          label: 'Userinfo',
          targetUrl: 'http://user:pass@127.0.0.1/hook',
          eventTypes: ['platform.ping'],
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'WEBHOOK_URL_INVALID',
    );

    const previousNodeEnv = process.env.NODE_ENV;
    const previousAllow = process.env.ALLOW_LIVE_WEBHOOK_TARGETS;
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_LIVE_WEBHOOK_TARGETS = '1';
    try {
      await assert.rejects(
        () =>
          upsertPlatformWebhookEndpoint(pool, {
            actorId,
            code: `live_meta_${stamp}`,
            label: 'Live metadata',
            targetUrl: 'https://169.254.169.254/latest/meta-data',
            eventTypes: ['platform.ping'],
          }),
        (err: unknown) => err instanceof TenantAccessError && err.code === 'WEBHOOK_TARGET_BLOCKED',
      );
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
      if (previousAllow === undefined) delete process.env.ALLOW_LIVE_WEBHOOK_TARGETS;
      else process.env.ALLOW_LIVE_WEBHOOK_TARGETS = previousAllow;
    }

    const disabledDelivery = await testPlatformWebhookEndpoint(pool, {
      actorId,
      endpointId: ep.id,
    });
    assert.ok(['success', 'failed'].includes(disabledDelivery.deliveryStatus));

    const deliveries = await listPlatformWebhookDeliveries(pool, { endpointId: ep.id, limit: 5 });
    assert.ok(deliveries.length >= 1);
    assert.ok(PLATFORM_WEBHOOK_EVENT_TYPES.includes('platform.ping'));
  } finally {
    await pool.end();
    if (previousKey === undefined) delete process.env.APP_ENCRYPTION_KEY;
    else process.env.APP_ENCRYPTION_KEY = previousKey;
  }
});