/**
 * Platform-wide SMS / WhatsApp provision (control plane).
 * Secret refs stored sealed; public reads never return secret material.
 */
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { openSecret, sealSecret } from './crypto-secret.js';
import { writeCredentialAudit, withControlTransaction } from './provider-credential-security.js';

type ControlClient = Pool | PoolClient;

export type SmsAdapter = 'none' | 'outbox' | 'twilio' | 'custom_http';
export type PushAdapter = 'none' | 'outbox' | 'web_push';

export type PlatformMessagingPublic = {
  smsAdapter: SmsAdapter;
  smsPlatformEnabled: boolean;
  smsSenderId: string | null;
  smsAccountSidConfigured: boolean;
  smsAuthSecretConfigured: boolean;
  smsCustomUrl: string | null;
  smsCustomSecretConfigured: boolean;
  waPlatformEnabled: boolean;
  waCustomUrl: string | null;
  waCustomSecretConfigured: boolean;
  pushAdapter: PushAdapter;
  pushPlatformEnabled: boolean;
  vapidPublicKey: string | null;
  vapidPrivateConfigured: boolean;
  vapidSubject: string | null;
  updatedAt: string;
};

export type PlatformMessagingSecrets = {
  smsAccountSidRef: string | null;
  smsAuthSecretRef: string | null;
  smsCustomSecretRef: string | null;
  waCustomSecretRef: string | null;
};

function encryptionKey(): string {
  const key = process.env.APP_ENCRYPTION_KEY?.trim() ?? '';
  if (key.length < 16) {
    throw new TenantAccessError('ENCRYPTION_KEY_MISSING', 'APP_ENCRYPTION_KEY is not configured');
  }
  return key;
}

function sealRef(ref: string | null | undefined): string | null {
  const t = ref?.trim() ?? '';
  if (!t) return null;
  if (!t.startsWith('env:') && !t.startsWith('file:')) {
    throw new TenantAccessError(
      'MESSAGING_SECRET_REF_INVALID',
      'Secrets must use env: or file: secret_ref',
    );
  }
  return sealSecret(t, encryptionKey());
}

function openRef(sealed: string | null): string | null {
  if (!sealed) return null;
  return openSecret(sealed, encryptionKey());
}

export async function getPlatformMessagingSettings(
  client: ControlClient,
): Promise<PlatformMessagingPublic> {
  const result = await client.query(`SELECT * FROM platform_messaging_settings WHERE id = 1`);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    return {
      smsAdapter: 'none',
      smsPlatformEnabled: false,
      smsSenderId: null,
      smsAccountSidConfigured: false,
      smsAuthSecretConfigured: false,
      smsCustomUrl: null,
      smsCustomSecretConfigured: false,
      waPlatformEnabled: false,
      waCustomUrl: null,
      waCustomSecretConfigured: false,
      pushAdapter: 'none',
      pushPlatformEnabled: false,
      vapidPublicKey: null,
      vapidPrivateConfigured: false,
      vapidSubject: null,
      updatedAt: new Date(0).toISOString(),
    };
  }
  return {
    smsAdapter: String(row.sms_adapter) as SmsAdapter,
    smsPlatformEnabled: Boolean(row.sms_platform_enabled),
    smsSenderId: row.sms_sender_id == null ? null : String(row.sms_sender_id),
    smsAccountSidConfigured: Boolean(row.sms_account_sid_sealed),
    smsAuthSecretConfigured: Boolean(row.sms_auth_secret_ref_sealed),
    smsCustomUrl: row.sms_custom_url == null ? null : String(row.sms_custom_url),
    smsCustomSecretConfigured: Boolean(row.sms_custom_secret_ref_sealed),
    waPlatformEnabled: Boolean(row.wa_platform_enabled),
    waCustomUrl: row.wa_custom_url == null ? null : String(row.wa_custom_url),
    waCustomSecretConfigured: Boolean(row.wa_custom_secret_ref_sealed),
    pushAdapter: row.push_adapter == null ? 'none' : (String(row.push_adapter) as PushAdapter),
    pushPlatformEnabled: Boolean(row.push_platform_enabled),
    vapidPublicKey: row.vapid_public_key == null ? null : String(row.vapid_public_key),
    vapidPrivateConfigured: Boolean(row.vapid_private_secret_ref_sealed),
    vapidSubject: row.vapid_subject == null ? null : String(row.vapid_subject),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

export async function loadPlatformMessagingSecrets(
  client: ControlClient,
): Promise<PlatformMessagingSecrets> {
  const result = await client.query(`SELECT * FROM platform_messaging_settings WHERE id = 1`);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    return {
      smsAccountSidRef: null,
      smsAuthSecretRef: null,
      smsCustomSecretRef: null,
      waCustomSecretRef: null,
    };
  }
  return {
    smsAccountSidRef: openRef(row.sms_account_sid_sealed == null ? null : String(row.sms_account_sid_sealed)),
    smsAuthSecretRef: openRef(
      row.sms_auth_secret_ref_sealed == null ? null : String(row.sms_auth_secret_ref_sealed),
    ),
    smsCustomSecretRef: openRef(
      row.sms_custom_secret_ref_sealed == null ? null : String(row.sms_custom_secret_ref_sealed),
    ),
    waCustomSecretRef: openRef(
      row.wa_custom_secret_ref_sealed == null ? null : String(row.wa_custom_secret_ref_sealed),
    ),
  };
}

export async function upsertPlatformMessagingSettings(
  client: ControlClient,
  input: {
    actorAccountId: string;
    smsAdapter?: SmsAdapter | undefined;
    smsPlatformEnabled?: boolean | undefined;
    smsSenderId?: string | null | undefined;
    smsAccountSidSecretRef?: string | null | undefined;
    smsAuthSecretRef?: string | null | undefined;
    smsCustomUrl?: string | null | undefined;
    smsCustomSecretRef?: string | null | undefined;
    waPlatformEnabled?: boolean | undefined;
    waCustomUrl?: string | null | undefined;
    waCustomSecretRef?: string | null | undefined;
    pushAdapter?: PushAdapter | undefined;
    pushPlatformEnabled?: boolean | undefined;
    vapidPublicKey?: string | null | undefined;
    vapidPrivateSecretRef?: string | null | undefined;
    vapidSubject?: string | null | undefined;
  },
): Promise<PlatformMessagingPublic> {
  const reject = async (code: string, message: string): Promise<never> => {
    await writeCredentialAudit(client, {
      actorId: input.actorAccountId,
      action: 'platform.messaging.credential.update',
      outcome: 'failed',
      target: 'platform_messaging_settings',
      targetId: '1',
      code,
    });
    throw new TenantAccessError(code, message);
  };
  const current = await client.query(`SELECT * FROM platform_messaging_settings WHERE id = 1`);
  const row = current.rows[0] as Record<string, unknown> | undefined;
  const adapter = (input.smsAdapter ?? (row ? String(row.sms_adapter) : 'none')) as SmsAdapter;
  if (!['none', 'outbox', 'twilio', 'custom_http'].includes(adapter)) {
    return reject('SMS_ADAPTER_INVALID', 'SMS adapter must be none, outbox, twilio or custom_http');
  }

  let smsAccountSidSealed: string | null;
  let smsAuthSealed: string | null;
  let smsCustomSealed: string | null;
  let waCustomSealed: string | null;
  try {
    smsAccountSidSealed =
      input.smsAccountSidSecretRef !== undefined
        ? sealRef(input.smsAccountSidSecretRef)
        : row?.sms_account_sid_sealed == null
          ? null
          : String(row.sms_account_sid_sealed);
    smsAuthSealed =
      input.smsAuthSecretRef !== undefined
        ? sealRef(input.smsAuthSecretRef)
        : row?.sms_auth_secret_ref_sealed == null
          ? null
          : String(row.sms_auth_secret_ref_sealed);
    smsCustomSealed =
      input.smsCustomSecretRef !== undefined
        ? sealRef(input.smsCustomSecretRef)
        : row?.sms_custom_secret_ref_sealed == null
          ? null
          : String(row.sms_custom_secret_ref_sealed);
    waCustomSealed =
      input.waCustomSecretRef !== undefined
        ? sealRef(input.waCustomSecretRef)
        : row?.wa_custom_secret_ref_sealed == null
          ? null
          : String(row.wa_custom_secret_ref_sealed);
  } catch (err) {
    if (err instanceof TenantAccessError) return reject(err.code, err.message);
    throw err;
  }

  const enabled = input.smsPlatformEnabled ?? Boolean(row?.sms_platform_enabled);
  const senderId =
    input.smsSenderId === undefined
      ? ((row?.sms_sender_id as string | null) ?? null)
      : input.smsSenderId?.trim() || null;
  const customUrl =
    input.smsCustomUrl === undefined
      ? ((row?.sms_custom_url as string | null) ?? null)
      : input.smsCustomUrl?.trim() || null;
  if (enabled && adapter === 'custom_http' && !customUrl) {
    return reject('SMS_CUSTOM_INCOMPLETE', 'Custom HTTP SMS requires a URL');
  }
  if (enabled && adapter === 'twilio' && (!senderId || !smsAuthSealed)) {
    return reject('SMS_TWILIO_INCOMPLETE', 'Twilio SMS requires a sender ID and auth secret ref');
  }

  await withControlTransaction(client, async (tx) => {
  await tx.query(
    `INSERT INTO platform_messaging_settings (
       id, sms_adapter, sms_platform_enabled, sms_sender_id,
       sms_account_sid_sealed, sms_auth_secret_ref_sealed,
       sms_custom_url, sms_custom_secret_ref_sealed,
       wa_platform_enabled, wa_custom_url, wa_custom_secret_ref_sealed,
       updated_at, updated_by_platform_account_id
     ) VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now(), $11)
     ON CONFLICT (id) DO UPDATE SET
       sms_adapter = EXCLUDED.sms_adapter,
       sms_platform_enabled = EXCLUDED.sms_platform_enabled,
       sms_sender_id = EXCLUDED.sms_sender_id,
       sms_account_sid_sealed = COALESCE(EXCLUDED.sms_account_sid_sealed, platform_messaging_settings.sms_account_sid_sealed),
       sms_auth_secret_ref_sealed = COALESCE(EXCLUDED.sms_auth_secret_ref_sealed, platform_messaging_settings.sms_auth_secret_ref_sealed),
       sms_custom_url = EXCLUDED.sms_custom_url,
       sms_custom_secret_ref_sealed = COALESCE(EXCLUDED.sms_custom_secret_ref_sealed, platform_messaging_settings.sms_custom_secret_ref_sealed),
       wa_platform_enabled = EXCLUDED.wa_platform_enabled,
       wa_custom_url = EXCLUDED.wa_custom_url,
       wa_custom_secret_ref_sealed = COALESCE(EXCLUDED.wa_custom_secret_ref_sealed, platform_messaging_settings.wa_custom_secret_ref_sealed),
       updated_at = now(),
       updated_by_platform_account_id = EXCLUDED.updated_by_platform_account_id`,
    [
      adapter,
      input.smsPlatformEnabled ?? Boolean(row?.sms_platform_enabled),
      input.smsSenderId === undefined
        ? (row?.sms_sender_id ?? null)
        : input.smsSenderId?.trim() || null,
      smsAccountSidSealed,
      smsAuthSealed,
      input.smsCustomUrl === undefined
        ? (row?.sms_custom_url ?? null)
        : input.smsCustomUrl?.trim() || null,
      smsCustomSealed,
      input.waPlatformEnabled ?? Boolean(row?.wa_platform_enabled),
      input.waCustomUrl === undefined
        ? (row?.wa_custom_url ?? null)
        : input.waCustomUrl?.trim() || null,
      waCustomSealed,
      input.actorAccountId,
    ],
  );

  const pushAdapter = (input.pushAdapter ??
    (row?.push_adapter == null ? 'none' : String(row.push_adapter))) as PushAdapter;
  if (!['none', 'outbox', 'web_push'].includes(pushAdapter)) {
    return reject('PUSH_ADAPTER_INVALID', 'Push adapter must be none, outbox or web_push');
  }
  let vapidPrivateSealed: string | null;
  try {
    vapidPrivateSealed =
      input.vapidPrivateSecretRef !== undefined
        ? sealRef(input.vapidPrivateSecretRef)
        : row?.vapid_private_secret_ref_sealed == null
          ? null
          : String(row.vapid_private_secret_ref_sealed);
  } catch (err) {
    if (err instanceof TenantAccessError) return reject(err.code, err.message);
    throw err;
  }
  const vapidPublic =
    input.vapidPublicKey === undefined
      ? ((row?.vapid_public_key as string | null) ?? null)
      : input.vapidPublicKey?.trim() || null;
  const vapidSubject =
    input.vapidSubject === undefined
      ? ((row?.vapid_subject as string | null) ?? null)
      : input.vapidSubject?.trim() || null;
  const pushEnabled = input.pushPlatformEnabled ?? Boolean(row?.push_platform_enabled);
  if (pushEnabled && pushAdapter === 'web_push' && (!vapidPublic || !vapidPrivateSealed)) {
    return reject(
      'PUSH_VAPID_INCOMPLETE',
      'Web Push live adapter requires a VAPID public key and private secret_ref',
    );
  }
  await tx.query(
    `UPDATE platform_messaging_settings
     SET push_adapter = $1,
         push_platform_enabled = $2,
         vapid_public_key = $3,
         vapid_private_secret_ref_sealed = COALESCE($4, vapid_private_secret_ref_sealed),
         vapid_subject = $5,
         updated_at = now(),
         updated_by_platform_account_id = $6
     WHERE id = 1`,
    [pushAdapter, pushEnabled, vapidPublic, vapidPrivateSealed, vapidSubject, input.actorAccountId],
  );

  const secretTouched =
    input.smsAccountSidSecretRef !== undefined ||
    input.smsAuthSecretRef !== undefined ||
    input.smsCustomSecretRef !== undefined ||
    input.waCustomSecretRef !== undefined ||
    input.vapidPrivateSecretRef !== undefined;
  await writeCredentialAudit(tx, {
    actorId: input.actorAccountId,
    action: secretTouched ? 'platform.messaging.credential.update' : 'platform.messaging.settings.update',
    outcome: 'ok',
    target: 'platform_messaging_settings',
    targetId: '1',
    code: secretTouched ? 'secret_replaced' : 'configuration',
  });
  });

  return getPlatformMessagingSettings(client);
}

export async function tenantChannelAvailability(
  client: ControlClient,
  tenantId: string,
): Promise<{ sms: boolean; whatsapp: boolean; reasonSms: string; reasonWhatsapp: string }> {
  const platform = await getPlatformMessagingSettings(client);
  const tenant = await client.query(
    `SELECT t.sms_enabled AS tenant_sms, t.whatsapp_enabled AS tenant_wa,
            p.sms_enabled AS plan_sms, p.whatsapp_enabled AS plan_wa
     FROM tenants t
     LEFT JOIN tenant_entitlements e
       ON e.tenant_id = t.id AND e.status = 'active'
     LEFT JOIN platform_plans p ON p.id = e.plan_id
     WHERE t.id = $1`,
    [tenantId],
  );
  const row = tenant.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    return {
      sms: false,
      whatsapp: false,
      reasonSms: 'SMS not provisioned',
      reasonWhatsapp: 'WhatsApp not provisioned',
    };
  }
  const planSms = Boolean(row.plan_sms);
  const planWa = Boolean(row.plan_wa);
  const tenantSms = Boolean(row.tenant_sms);
  const tenantWa = Boolean(row.tenant_wa);

  const smsReady =
    platform.smsPlatformEnabled &&
    platform.smsAdapter !== 'none' &&
    (platform.smsAdapter === 'outbox'
      ? true
      : platform.smsAdapter === 'twilio'
        ? platform.smsAuthSecretConfigured && Boolean(platform.smsSenderId)
        : platform.smsCustomUrl != null && platform.smsCustomSecretConfigured);
  const waReady = platform.waPlatformEnabled && platform.waCustomUrl != null && platform.waCustomSecretConfigured;

  const sms = smsReady && planSms && tenantSms;
  const whatsapp = waReady && planWa && tenantWa;
  return {
    sms,
    whatsapp,
    reasonSms: sms
      ? 'ok'
      : !smsReady
        ? 'SMS not provisioned'
        : !planSms
          ? 'SMS not enabled on subscription package'
          : 'SMS not enabled for this school',
    reasonWhatsapp: whatsapp
      ? 'ok'
      : !waReady
        ? 'WhatsApp not provisioned'
        : !planWa
          ? 'WhatsApp not enabled on subscription package'
          : 'WhatsApp not enabled for this school',
  };
}

export async function listTenantChannelFlags(client: ControlClient) {
  const result = await client.query(
    `SELECT t.id, t.slug, t.display_name, t.sms_enabled, t.whatsapp_enabled,
            t.platform_email_allowed, t.platform_web_push_allowed,
            p.code AS plan_code, p.sms_enabled AS plan_sms, p.whatsapp_enabled AS plan_wa
     FROM tenants t
     LEFT JOIN tenant_entitlements e
       ON e.tenant_id = t.id AND e.status = 'active'
     LEFT JOIN platform_plans p ON p.id = e.plan_id
     ORDER BY t.slug`,
  );
  return result.rows.map((r) => ({
    tenantId: String(r.id),
    slug: String(r.slug),
    displayName: String(r.display_name),
    smsEnabled: Boolean(r.sms_enabled),
    whatsappEnabled: Boolean(r.whatsapp_enabled),
    emailAllowed: Boolean(r.platform_email_allowed),
    webPushAllowed: Boolean(r.platform_web_push_allowed),
    planCode: r.plan_code == null ? null : String(r.plan_code),
    planSmsEnabled: Boolean(r.plan_sms),
    planWhatsappEnabled: Boolean(r.plan_wa),
  }));
}

export async function setTenantChannelFlags(
  client: ControlClient,
  input: {
    tenantId: string;
    smsEnabled?: boolean | undefined;
    whatsappEnabled?: boolean | undefined;
    emailAllowed?: boolean | undefined;
    webPushAllowed?: boolean | undefined;
  },
) {
  const current = await client.query(
    `SELECT t.id, t.sms_enabled, t.whatsapp_enabled,
            t.platform_email_allowed, t.platform_web_push_allowed,
            p.sms_enabled AS plan_sms, p.whatsapp_enabled AS plan_wa
     FROM tenants t
     LEFT JOIN tenant_entitlements e
       ON e.tenant_id = t.id AND e.status = 'active'
     LEFT JOIN platform_plans p ON p.id = e.plan_id
     WHERE t.id = $1`,
    [input.tenantId],
  );
  const row = current.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new TenantAccessError('TENANT_NOT_FOUND', 'School not found');
  const nextSms = input.smsEnabled ?? Boolean(row.sms_enabled);
  const nextWa = input.whatsappEnabled ?? Boolean(row.whatsapp_enabled);
  const nextEmail = input.emailAllowed ?? Boolean(row.platform_email_allowed);
  const nextPush = input.webPushAllowed ?? Boolean(row.platform_web_push_allowed);
  if (nextSms && !Boolean(row.plan_sms)) {
    throw new TenantAccessError(
      'SMS_PACKAGE_DISABLED',
      'SMS cannot be turned on while the subscription package has SMS off',
    );
  }
  if (nextWa && !Boolean(row.plan_wa)) {
    throw new TenantAccessError(
      'WHATSAPP_PACKAGE_DISABLED',
      'WhatsApp cannot be turned on while the subscription package has WhatsApp off',
    );
  }
  await client.query(
    `UPDATE tenants
     SET sms_enabled = $2, whatsapp_enabled = $3,
         platform_email_allowed = $4, platform_web_push_allowed = $5,
         updated_at = now()
     WHERE id = $1`,
    [input.tenantId, nextSms, nextWa, nextEmail, nextPush],
  );
  const list = await listTenantChannelFlags(client);
  return list.find((t) => t.tenantId === input.tenantId)!;
}
