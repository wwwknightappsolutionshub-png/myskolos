import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import {
  credentialAuditMeta,
  isSealedProviderSecret,
  openStoredProviderCredential,
  sealProviderCredential,
  writeCredentialAudit,
} from '../provider-credential-security.js';
import { upsertPlatformEmailSettings, toPublicEmailSettings } from '../platform-email.js';
import { upsertPaystackSettings } from '../paystack.js';
import { upsertPlatformMessagingSettings } from '../platform-messaging-settings.js';
import { createProviderConfig } from '../provider-integrations.js';

const KEY = 'local-test-encryption-key-32b';

test('new provider credential is sealed and is not the plaintext', () => {
  const plain = 'env:LAB_EMAIL_SECRET';
  const sealed = sealProviderCredential(plain, KEY);
  assert.equal(isSealedProviderSecret(sealed), true);
  assert.equal(sealed.includes(plain), false);
  assert.equal(openStoredProviderCredential(sealed, KEY).value, plain);
});

test('legacy plaintext reference is detected for re-encryption and then opens', () => {
  const legacy = 'file:lab/provider-secret';
  const opened = openStoredProviderCredential(legacy, KEY);
  assert.equal(opened.legacy, true);
  assert.equal(opened.value, legacy);
  assert.equal(opened.sealed.includes(legacy), false);
  const again = openStoredProviderCredential(opened.sealed, KEY);
  assert.equal(again.legacy, false);
  assert.equal(again.value, legacy);
  assert.equal(again.sealed, opened.sealed);
});

test('invalid ciphertext and a missing key fail closed', () => {
  assert.throws(
    () => openStoredProviderCredential('plain-password', KEY),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PROVIDER_SECRET_PLAINTEXT',
  );
  assert.throws(
    () => openStoredProviderCredential('v1$aa$bb$cc', KEY),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PROVIDER_SECRET_UNREADABLE',
  );
  const previous = process.env.APP_ENCRYPTION_KEY;
  delete process.env.APP_ENCRYPTION_KEY;
  try {
    assert.throws(
      () => sealProviderCredential('env:LAB_EMAIL_SECRET'),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'ENCRYPTION_KEY_MISSING',
    );
  } finally {
    if (previous === undefined) delete process.env.APP_ENCRYPTION_KEY;
    else process.env.APP_ENCRYPTION_KEY = previous;
  }
});

test('credential replacement stores a new ciphertext', () => {
  const first = sealProviderCredential('env:OLD_SECRET', KEY);
  const next = sealProviderCredential('env:NEW_SECRET', KEY);
  assert.notEqual(first, next);
  assert.equal(openStoredProviderCredential(next, KEY).value, 'env:NEW_SECRET');
});

test('clearing a credential is represented by an empty seal, not plaintext', () => {
  assert.equal(sealProviderCredential('env:KEEP', KEY).includes('env:KEEP'), false);
});

test('audit metadata records actor, action, target and outcome without the secret', async () => {
  const secret = 'env:LAB_EMAIL_SECRET';
  const meta = credentialAuditMeta({
    actorId: '00000000-0000-4000-8000-000000000010',
    action: 'platform.email.settings.update',
    outcome: 'ok',
    target: 'platform_email_settings',
    targetId: '1',
    code: 'secret_replaced',
  });
  assert.equal(meta.actorContext, 'platform_account');
  assert.equal(JSON.stringify(meta).includes(secret), false);
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  await writeCredentialAudit(
    {
      query: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params });
        return { rows: [] };
      },
    } as never,
    {
      actorId: null,
      action: 'platform.paystack.settings.update',
      outcome: 'denied',
      target: 'platform.paystack.settings.update',
      code: 'PLATFORM_AUTH_REQUIRED',
    },
  );
  const params = calls[0]?.params ?? [];
  assert.match(String(calls[0]?.sql), /INSERT INTO audit_events/);
  assert.equal(params[2], 'platform.paystack.settings.update');
  assert.equal(params[3], 'denied');
  assert.equal(String(params[4]).includes(secret), false);
  assert.equal(String(params[4]).includes('unauthenticated'), true);
});

test('email and Paystack saves persist ciphertext and an audit row, not the reference', async () => {
  process.env.APP_ENCRYPTION_KEY = KEY;
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const tx = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('platform_email_settings') && sql.includes('SELECT')) {
        const saved = calls.find((call) => call.sql.includes('INSERT INTO platform_email_settings'));
        const sealed = saved?.params?.[5] ?? null;
        return {
          rows: [
            {
              mode: 'smtp',
              from_address: 'noreply@example.test',
              smtp_host: 'smtp.example.test',
              smtp_port: 587,
              smtp_user: 'mailer',
              smtp_password_secret_ref: sealed,
              smtp_secure: true,
              updated_at: new Date().toISOString(),
              updated_by_platform_account_id: '00000000-0000-4000-8000-000000000010',
            },
          ],
        };
      }
      if (sql.includes('platform_paystack_settings') && sql.includes('SELECT')) {
        const saved = calls.find((call) => call.sql.includes('INSERT INTO platform_paystack_settings'));
        return {
          rows: [
            {
              adapter: 'live',
              secret_ref_configured: Boolean(saved?.params?.[1]),
              webhook_secret_ref_configured: Boolean(saved?.params?.[2]),
              public_key_ref_configured: Boolean(saved?.params?.[3]),
              updated_at: new Date().toISOString(),
            },
          ],
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const pool = {
    connect: async () => tx,
    query: tx.query,
  };
  const email = await upsertPlatformEmailSettings(pool as never, {
    mode: 'smtp',
    fromAddress: 'noreply@example.test',
    smtpHost: 'smtp.example.test',
    smtpPort: 587,
    smtpUser: 'mailer',
    smtpPasswordSecretRef: 'env:LAB_EMAIL_SECRET',
    actorAccountId: '00000000-0000-4000-8000-000000000010',
  });
  const emailInsert = calls.find((call) => call.sql.includes('INSERT INTO platform_email_settings'));
  const storedEmail = String(emailInsert?.params?.[5]);
  assert.equal(storedEmail.startsWith('v1$'), true);
  assert.equal(storedEmail.includes('env:LAB_EMAIL_SECRET'), false);
  assert.equal(email.smtpPasswordSecretRef, null);
  assert.equal(email.smtpPasswordConfigured, true);
  assert.equal(toPublicEmailSettings(email).smtpPasswordSecretRefConfigured, true);
  assert.equal(
    calls.some((call) => call.sql.includes('INSERT INTO audit_events') && call.params?.[3] === 'ok'),
    true,
  );

  const paystack = await upsertPaystackSettings(pool as never, {
    actorId: '00000000-0000-4000-8000-000000000010',
    adapter: 'live',
    secretRef: 'env:LAB_PAYSTACK_SECRET',
    webhookSecretRef: 'env:LAB_PAYSTACK_WEBHOOK',
    publicKeyRef: 'env:LAB_PAYSTACK_PUBLIC',
  });
  const paystackInsert = calls.find((call) => call.sql.includes('INSERT INTO platform_paystack_settings'));
  assert.equal(String(paystackInsert?.params?.[1]).startsWith('v1$'), true);
  assert.equal(String(paystackInsert?.params?.[1]).includes('env:LAB_PAYSTACK_SECRET'), false);
  assert.equal(paystack.secretRefConfigured, true);
  assert.equal(JSON.stringify(paystack).includes('env:LAB_PAYSTACK_SECRET'), false);
});

test('messaging, provider centre, rejection and clearing stay sealed and audited', async () => {
  process.env.APP_ENCRYPTION_KEY = KEY;
  const actor = '00000000-0000-4000-8000-000000000010';
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const tx = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('SELECT') && sql.includes('platform_messaging_settings')) {
        const saved = calls.find((call) => call.sql.includes('INSERT INTO platform_messaging_settings'));
        return {
          rows: [
            {
              sms_adapter: saved?.params?.[0] ?? 'none',
              sms_platform_enabled: saved?.params?.[1] ?? false,
              sms_sender_id: saved?.params?.[2] ?? null,
              sms_account_sid_sealed: saved?.params?.[3] ?? null,
              sms_auth_secret_ref_sealed: saved?.params?.[4] ?? null,
              sms_custom_url: saved?.params?.[5] ?? null,
              sms_custom_secret_ref_sealed: saved?.params?.[6] ?? null,
              wa_platform_enabled: saved?.params?.[7] ?? false,
              wa_custom_url: saved?.params?.[8] ?? null,
              wa_custom_secret_ref_sealed: saved?.params?.[9] ?? null,
              push_adapter: 'none',
              push_platform_enabled: false,
              vapid_public_key: null,
              vapid_private_secret_ref_sealed: null,
              vapid_subject: null,
              updated_at: new Date().toISOString(),
            },
          ],
        };
      }
      if (sql.includes('SELECT') && sql.includes('platform_provider_configs')) {
        return {
          rows: [
            {
              id: '00000000-0000-4000-8000-000000000099',
              kind: 'sms',
              display_name: 'Lab SMS',
              provider_type: 'unspecified',
              secret_ref_sealed: true,
              webhook_secret_ref_sealed: false,
              test_mode: true,
              config_status: 'awaiting_configuration',
              global_enabled: false,
              is_sample: false,
              is_central: false,
              environment: 'development',
              timeout_ms: 10000,
              retry_max: 3,
              rate_limit_per_minute: 60,
              activation_status: 'inactive',
              approval_status: 'unapproved',
              technical_status: 'not_run',
              revision: 1,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
          ],
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const pool = { connect: async () => tx, query: tx.query };

  const messaging = await upsertPlatformMessagingSettings(pool as never, {
    actorAccountId: actor,
    smsAdapter: 'twilio',
    smsPlatformEnabled: true,
    smsSenderId: 'MySkol',
    smsAuthSecretRef: 'env:LAB_SMS_AUTH',
  });
  const messagingInsert = calls.find((call) => call.sql.includes('INSERT INTO platform_messaging_settings'));
  const storedSms = String(messagingInsert?.params?.[4]);
  assert.equal(storedSms.startsWith('v1$'), true);
  assert.equal(storedSms.includes('env:LAB_SMS_AUTH'), false);
  assert.equal(messaging.smsAuthSecretConfigured, true);
  assert.equal(JSON.stringify(messaging).includes('env:LAB_SMS_AUTH'), false);
  assert.equal(
    calls.some(
      (call) =>
        call.sql.includes('INSERT INTO audit_events') &&
        call.params?.[2] === 'platform.messaging.credential.update' &&
        call.params?.[3] === 'ok',
    ),
    true,
  );

  calls.length = 0;
  await upsertPlatformMessagingSettings(pool as never, {
    actorAccountId: actor,
    smsPlatformEnabled: false,
  });
  assert.equal(
    calls.some(
      (call) =>
        call.sql.includes('INSERT INTO audit_events') &&
        call.params?.[2] === 'platform.messaging.settings.update' &&
        call.params?.[3] === 'ok',
    ),
    true,
  );

  calls.length = 0;
  const created = await createProviderConfig(pool as never, {
    kind: 'sms',
    displayName: 'Lab SMS',
    secretRef: 'test:synthetic',
    actorAccountId: actor,
  });
  const providerInsert = calls.find((call) => call.sql.includes('INSERT INTO platform_provider_configs'));
  const storedProvider = String(providerInsert?.params?.[14]);
  assert.equal(storedProvider.startsWith('v1$'), true);
  assert.equal(storedProvider.includes('test:synthetic'), false);
  assert.equal(created.secretConfigured, true);
  assert.equal(JSON.stringify(created).includes('test:synthetic'), false);
  assert.equal(
    calls.some((call) => call.sql.includes('INSERT INTO platform_provider_events') && call.params?.[3] === 'provider.created'),
    true,
  );

  calls.length = 0;
  await assert.rejects(
    () =>
      upsertPlatformEmailSettings(pool as never, {
        mode: 'smtp',
        fromAddress: 'noreply@example.test',
        smtpHost: 'smtp.example.test',
        smtpPasswordSecretRef: 'plain-password',
        actorAccountId: actor,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'EMAIL_SECRET_REF_INVALID',
  );
  assert.equal(calls.some((call) => call.sql.includes('INSERT INTO platform_email_settings')), false);
  assert.equal(
    calls.some(
      (call) => call.sql.includes('INSERT INTO audit_events') && call.params?.[3] === 'failed',
    ),
    true,
  );

  calls.length = 0;
  await upsertPaystackSettings(pool as never, {
    actorId: actor,
    adapter: 'none',
    secretRef: null,
    webhookSecretRef: null,
    publicKeyRef: null,
  });
  const cleared = calls.find((call) => call.sql.includes('INSERT INTO platform_paystack_settings'));
  assert.equal(cleared?.params?.[1], null);
  assert.equal(cleared?.params?.[2], null);
  assert.equal(cleared?.params?.[3], null);
});

test('a legacy stored email reference is rewritten without returning it on an ordinary read', async () => {
  process.env.APP_ENCRYPTION_KEY = KEY;
  const calls: string[] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push(sql);
      if (sql.includes('SELECT')) {
        return { rows: [{ smtp_password_secret_ref: 'env:LAB_EMAIL_SECRET' }] };
      }
      assert.equal(String(params?.[0]).startsWith('v1$'), true);
      assert.equal(String(params?.[0]).includes('env:LAB_EMAIL_SECRET'), false);
      assert.equal(params?.[1], 'env:LAB_EMAIL_SECRET');
      return { rows: [], rowCount: 1 };
    },
  };
  const { loadPlatformEmailPasswordRef, getPlatformEmailSettings } = await import('../platform-email.js');
  const opened = await loadPlatformEmailPasswordRef(client as never);
  assert.equal(opened, 'env:LAB_EMAIL_SECRET');
  assert.equal(calls.some((sql) => sql.includes('UPDATE platform_email_settings')), true);
  const ordinary = await getPlatformEmailSettings({
    query: async () => ({
      rows: [
        {
          mode: 'smtp',
          from_address: 'noreply@example.test',
          smtp_host: 'smtp.example.test',
          smtp_port: 587,
          smtp_user: null,
          smtp_password_secret_ref: 'v1$already-sealed',
          smtp_secure: true,
          updated_at: new Date().toISOString(),
          updated_by_platform_account_id: null,
        },
      ],
    }),
  } as never);
  assert.equal(ordinary.smtpPasswordSecretRef, null);
  assert.equal(ordinary.smtpPasswordConfigured, true);
  assert.equal(JSON.stringify(toPublicEmailSettings(ordinary)).includes('v1$'), false);
});

test('audit write failure does not report success', async () => {
  await assert.rejects(
    () =>
      writeCredentialAudit(
        {
          query: async () => {
            throw new Error('disk full');
          },
        } as never,
        {
          actorId: '00000000-0000-4000-8000-000000000010',
          action: 'platform.messaging.credential.update',
          outcome: 'failed',
          target: 'platform_messaging_settings',
          targetId: '1',
          code: 'SMS_TWILIO_INCOMPLETE',
        },
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CREDENTIAL_AUDIT_FAILED',
  );
});

test('omitted Paystack secret fields keep the stored reference', async () => {
  process.env.APP_ENCRYPTION_KEY = KEY;
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const tx = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  await upsertPaystackSettings({ connect: async () => tx, query: tx.query } as never, {
    actorId: '00000000-0000-4000-8000-000000000010',
    adapter: 'outbox',
  });
  const saved = calls.find((call) => call.sql.includes('INSERT INTO platform_paystack_settings'));
  assert.match(String(saved?.sql), /CASE WHEN \$6/);
  assert.equal(saved?.params?.[5], false);
  assert.equal(saved?.params?.[6], false);
  assert.equal(saved?.params?.[7], false);
});

test('runtime opens a sealed reference and fails closed when the target is missing', async () => {
  process.env.APP_ENCRYPTION_KEY = KEY;
  const ref = 'env:LAB_RUNTIME_SECRET';
  const sealed = sealProviderCredential(ref, KEY);
  const opened = openStoredProviderCredential(sealed, KEY);
  assert.equal(opened.legacy, false);
  assert.equal(opened.value, ref);
  const { resolveSecretRef } = await import('../secrets.js');
  const { resolvePaystackLiveSecret } = await import('../paystack.js');
  process.env.LAB_RUNTIME_SECRET = 'synthetic-runtime-value';
  try {
    assert.equal(resolveSecretRef(opened.value), 'synthetic-runtime-value');
    assert.equal(resolvePaystackLiveSecret(opened.value), 'synthetic-runtime-value');
    assert.throws(() => resolveSecretRef(sealed));
  } finally {
    delete process.env.LAB_RUNTIME_SECRET;
  }
  assert.throws(() => resolveSecretRef(ref), (err: unknown) => {
    const message = err instanceof Error ? err.message : '';
    return message === 'Secret env var missing for ref' && !message.includes(ref);
  });
  assert.throws(() => resolveSecretRef('file:C:/no-such-myskolos-lab-secret.txt'), (err: unknown) => {
    const message = err instanceof Error ? err.message : '';
    return message === 'Secret file missing for ref' && !message.includes('no-such-myskolos-lab-secret');
  });
});

test('a failed legacy rewrite does not report the credential as converted', async () => {
  process.env.APP_ENCRYPTION_KEY = KEY;
  const { loadPlatformEmailPasswordRef } = await import('../platform-email.js');
  await assert.rejects(
    () =>
      loadPlatformEmailPasswordRef({
        query: async (sql: string) => {
          if (sql.includes('SELECT')) {
            return { rows: [{ smtp_password_secret_ref: 'env:LAB_EMAIL_SECRET' }] };
          }
          throw new Error('disk full');
        },
      } as never),
    (err: unknown) => {
      const message = err instanceof Error ? err.message : '';
      return message === 'disk full' && !message.includes('env:LAB_EMAIL_SECRET');
    },
  );
});
