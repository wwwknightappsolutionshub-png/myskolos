import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations } from '../migrate.js';
import { TenantAccessError } from '../errors.js';
import {
  loadPlatformEmailPasswordRef,
  upsertPlatformEmailSettings,
} from '../platform-email.js';
import {
  loadPlatformMessagingSecrets,
  upsertPlatformMessagingSettings,
} from '../platform-messaging-settings.js';
import { createProviderConfig, runProviderConfigTest } from '../provider-integrations.js';
import { getPaystackSettingsInternal, upsertPaystackSettings } from '../paystack.js';
import { resolveSecretRef } from '../secrets.js';

const KEY = 'local-test-encryption-key-32b';
const EMAIL_REF = 'env:LAB_EMAIL_SECRET';
const EMAIL_NEXT = 'env:LAB_EMAIL_SECRET_NEXT';
const LEGACY_REF = 'env:LAB_LEGACY_EMAIL';
const PAY_REF = 'env:LAB_PAYSTACK_SECRET';
const SMS_REF = 'env:LAB_SMS_AUTH';

test('disposable database stores ciphertext, audits it, and rolls back when the audit write fails', async () => {
  process.env.APP_ENCRYPTION_KEY = KEY;
  process.env.LAB_EMAIL_SECRET = 'synthetic-email-secret';
  process.env.LAB_PAYSTACK_SECRET = 'synthetic-paystack-secret';
  process.env.LAB_SMS_AUTH = 'synthetic-sms-secret';
  const adminUrl =
    process.env.LOCAL_PG_ADMIN_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
  const dbName = `myskolos_cred_${Date.now()}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${dbName}`);
  } finally {
    await admin.end();
  }
  const url = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  const actorId = randomUUID();
  try {
    await applyMigrations(pool, 'control');
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash)
       VALUES ($1, $2, 'not-a-credential')`,
      [actorId, `cred.${actorId}@platform.test`],
    );

    const email = await upsertPlatformEmailSettings(pool, {
      mode: 'smtp',
      fromAddress: 'noreply@example.test',
      smtpHost: 'smtp.example.test',
      smtpPasswordSecretRef: EMAIL_REF,
      actorAccountId: actorId,
    });
    assert.equal(email.smtpPasswordSecretRef, null);
    assert.equal(email.smtpPasswordConfigured, true);
    const storedEmail = await pool.query(
      `SELECT smtp_password_secret_ref AS stored FROM platform_email_settings WHERE id = 1`,
    );
    const emailCipher = String(storedEmail.rows[0]?.stored);
    assert.equal(emailCipher.startsWith('v1$'), true);
    assert.equal(emailCipher.includes(EMAIL_REF), false);
    assert.equal(await loadPlatformEmailPasswordRef(pool), EMAIL_REF);
    assert.equal(resolveSecretRef(EMAIL_REF), 'synthetic-email-secret');

    const emailAudit = await pool.query(
      `SELECT actor_id, action, outcome, correlation_id, meta
       FROM audit_events WHERE action = 'platform.email.settings.update'`,
    );
    assert.equal(emailAudit.rows.length, 1);
    assert.equal(String(emailAudit.rows[0]?.actor_id), actorId);
    assert.equal(emailAudit.rows[0]?.outcome, 'ok');
    assert.equal(emailAudit.rows[0]?.correlation_id, null);
    const emailAuditText = JSON.stringify(emailAudit.rows[0]?.meta);
    assert.equal(emailAuditText.includes(EMAIL_REF), false);
    assert.equal(emailAuditText.includes(emailCipher), false);
    assert.equal(emailAuditText.includes(KEY), false);

    await pool.query(`UPDATE platform_email_settings SET smtp_password_secret_ref = $1 WHERE id = 1`, [
      LEGACY_REF,
    ]);
    assert.equal(await loadPlatformEmailPasswordRef(pool), LEGACY_REF);
    const converted = await pool.query(
      `SELECT smtp_password_secret_ref AS stored FROM platform_email_settings WHERE id = 1`,
    );
    const convertedCipher = String(converted.rows[0]?.stored);
    assert.equal(convertedCipher.startsWith('v1$'), true);
    assert.equal(convertedCipher.includes(LEGACY_REF), false);
    assert.equal(await loadPlatformEmailPasswordRef(pool), LEGACY_REF);
    const afterRestart = await pool.query(
      `SELECT smtp_password_secret_ref AS stored FROM platform_email_settings WHERE id = 1`,
    );
    assert.equal(String(afterRestart.rows[0]?.stored), convertedCipher);

    await pool.query(`UPDATE platform_email_settings SET smtp_password_secret_ref = $1 WHERE id = 1`, [
      LEGACY_REF,
    ]);
    const raced = await Promise.all([
      loadPlatformEmailPasswordRef(pool),
      loadPlatformEmailPasswordRef(pool),
    ]);
    assert.deepEqual(raced, [LEGACY_REF, LEGACY_REF]);
    const racedStored = await pool.query(
      `SELECT smtp_password_secret_ref AS stored FROM platform_email_settings WHERE id = 1`,
    );
    assert.equal(String(racedStored.rows[0]?.stored).startsWith('v1$'), true);
    assert.equal(String(racedStored.rows[0]?.stored).includes(LEGACY_REF), false);

    await pool.query(`
      CREATE FUNCTION myskolos_fail_email_audit() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.action = 'platform.email.settings.update' THEN
          RAISE EXCEPTION 'audit unavailable';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER myskolos_fail_email_audit
      BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION myskolos_fail_email_audit();
    `);
    const beforeFailure = String(racedStored.rows[0]?.stored);
    await assert.rejects(
      () =>
        upsertPlatformEmailSettings(pool, {
          mode: 'smtp',
          fromAddress: 'noreply@example.test',
          smtpHost: 'smtp.example.test',
          smtpPasswordSecretRef: EMAIL_NEXT,
          actorAccountId: actorId,
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'CREDENTIAL_AUDIT_FAILED',
    );
    const afterFailure = await pool.query(
      `SELECT smtp_password_secret_ref AS stored FROM platform_email_settings WHERE id = 1`,
    );
    assert.equal(String(afterFailure.rows[0]?.stored), beforeFailure);
    assert.equal(String(afterFailure.rows[0]?.stored).includes(EMAIL_NEXT), false);
    await pool.query(`DROP TRIGGER myskolos_fail_email_audit ON audit_events`);

    await upsertPaystackSettings(pool, {
      actorId,
      adapter: 'live',
      secretRef: PAY_REF,
      webhookSecretRef: PAY_REF,
      publicKeyRef: PAY_REF,
    });
    const payStored = await pool.query(
      `SELECT secret_ref AS stored FROM platform_paystack_settings WHERE id = 1`,
    );
    const payCipher = String(payStored.rows[0]?.stored);
    assert.equal(payCipher.startsWith('v1$'), true);
    assert.equal(payCipher.includes(PAY_REF), false);
    await upsertPaystackSettings(pool, { actorId, adapter: 'live' });
    const payKept = await pool.query(
      `SELECT secret_ref AS stored FROM platform_paystack_settings WHERE id = 1`,
    );
    assert.equal(String(payKept.rows[0]?.stored), payCipher);
    const payInternal = await getPaystackSettingsInternal(pool);
    assert.equal(payInternal.secretRef, PAY_REF);
    assert.equal(resolveSecretRef(payInternal.secretRef ?? ''), 'synthetic-paystack-secret');
    const payPublic = JSON.stringify({
      adapter: payInternal.adapter,
      secretRefConfigured: payInternal.secretRefConfigured,
    });
    assert.equal(payPublic.includes(PAY_REF), false);
    assert.equal(payPublic.includes(payCipher), false);
    await upsertPaystackSettings(pool, {
      actorId,
      adapter: 'none',
      secretRef: null,
      webhookSecretRef: null,
      publicKeyRef: null,
    });
    const payCleared = await pool.query(
      `SELECT secret_ref, webhook_secret_ref, public_key_ref FROM platform_paystack_settings WHERE id = 1`,
    );
    assert.equal(payCleared.rows[0]?.secret_ref, null);
    assert.equal(payCleared.rows[0]?.webhook_secret_ref, null);
    assert.equal(payCleared.rows[0]?.public_key_ref, null);

    const messaging = await upsertPlatformMessagingSettings(pool, {
      actorAccountId: actorId,
      smsAdapter: 'twilio',
      smsPlatformEnabled: true,
      smsSenderId: 'MySkol',
      smsAuthSecretRef: SMS_REF,
      smsAccountSidSecretRef: SMS_REF,
    });
    assert.equal(JSON.stringify(messaging).includes(SMS_REF), false);
    const smsStored = await pool.query(
      `SELECT sms_auth_secret_ref_sealed AS stored FROM platform_messaging_settings WHERE id = 1`,
    );
    assert.equal(String(smsStored.rows[0]?.stored).startsWith('v1$'), true);
    assert.equal(String(smsStored.rows[0]?.stored).includes(SMS_REF), false);
    const smsSecrets = await loadPlatformMessagingSecrets(pool);
    assert.equal(smsSecrets.smsAuthSecretRef, SMS_REF);
    assert.equal(resolveSecretRef(smsSecrets.smsAuthSecretRef ?? ''), 'synthetic-sms-secret');

    const provider = await createProviderConfig(pool, {
      kind: 'sms',
      displayName: 'Lab SMS',
      secretRef: 'test:synthetic',
      isSample: true,
      actorAccountId: actorId,
    });
    assert.equal(provider.secretConfigured, true);
    assert.equal(JSON.stringify(provider).includes('test:synthetic'), false);
    const providerStored = await pool.query(
      `SELECT secret_ref_sealed AS stored FROM platform_provider_configs WHERE id = $1`,
      [provider.id],
    );
    assert.equal(String(providerStored.rows[0]?.stored).startsWith('v1$'), true);
    const tested = await runProviderConfigTest(pool, provider.id, actorId);
    assert.equal(tested.outcome, 'simulated');
    assert.equal(tested.liveConnection, false);
    assert.equal(JSON.stringify(tested).includes('test:synthetic'), false);
    const providerAudit = await pool.query(
      `SELECT action FROM platform_provider_events WHERE config_id = $1 ORDER BY created_at`,
      [provider.id],
    );
    assert.deepEqual(
      providerAudit.rows.map((row) => String(row.action)),
      ['provider.created', 'provider.test'],
    );
  } finally {
    delete process.env.LAB_EMAIL_SECRET;
    delete process.env.LAB_PAYSTACK_SECRET;
    delete process.env.LAB_SMS_AUTH;
    await pool.end();
    const drop = new pg.Client({ connectionString: adminUrl });
    await drop.connect();
    try {
      await drop.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName],
      );
      await drop.query(`DROP DATABASE IF EXISTS ${dbName}`);
    } finally {
      await drop.end();
    }
  }
});
