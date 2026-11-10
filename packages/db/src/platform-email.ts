/**
 * Control-plane transactional email settings (singleton).
 * Modes are provider-neutral: disabled | outbox | smtp.
 * Never store raw SMTP passwords — only secret_ref (env: / file:).
 */
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

type ControlClient = Pool | PoolClient;

export type PlatformEmailMode = 'disabled' | 'outbox' | 'smtp';

export interface PlatformEmailSettings {
  mode: PlatformEmailMode;
  fromAddress: string | null;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpUser: string | null;
  smtpPasswordSecretRef: string | null;
  smtpSecure: boolean;
  updatedAt: string;
  updatedByPlatformAccountId: string | null;
}

function mapRow(row: Record<string, unknown>): PlatformEmailSettings {
  return {
    mode: String(row.mode) as PlatformEmailMode,
    fromAddress: (row.from_address as string | null) ?? null,
    smtpHost: (row.smtp_host as string | null) ?? null,
    smtpPort: row.smtp_port == null ? null : Number(row.smtp_port),
    smtpUser: (row.smtp_user as string | null) ?? null,
    smtpPasswordSecretRef: (row.smtp_password_secret_ref as string | null) ?? null,
    smtpSecure: Boolean(row.smtp_secure),
    updatedAt: String(row.updated_at),
    updatedByPlatformAccountId: (row.updated_by_platform_account_id as string | null) ?? null,
  };
}

export async function getPlatformEmailSettings(
  client: ControlClient,
): Promise<PlatformEmailSettings> {
  const result = await client.query(
    `SELECT mode, from_address, smtp_host, smtp_port, smtp_user, smtp_password_secret_ref,
            smtp_secure, updated_at, updated_by_platform_account_id
     FROM platform_email_settings WHERE id = 1`,
  );
  const row = result.rows[0];
  if (!row) {
    return {
      mode: 'disabled',
      fromAddress: null,
      smtpHost: null,
      smtpPort: null,
      smtpUser: null,
      smtpPasswordSecretRef: null,
      smtpSecure: true,
      updatedAt: new Date(0).toISOString(),
      updatedByPlatformAccountId: null,
    };
  }
  return mapRow(row);
}

/** Public view — never returns secret_ref values to clients as secrets; ref path only. */
export function toPublicEmailSettings(settings: PlatformEmailSettings) {
  return {
    mode: settings.mode,
    fromAddress: settings.fromAddress,
    smtpHost: settings.smtpHost,
    smtpPort: settings.smtpPort,
    smtpUser: settings.smtpUser,
    smtpPasswordSecretRefConfigured: Boolean(settings.smtpPasswordSecretRef),
    smtpSecure: settings.smtpSecure,
    updatedAt: settings.updatedAt,
  };
}

export async function upsertPlatformEmailSettings(
  client: ControlClient,
  input: {
    mode: PlatformEmailMode;
    fromAddress?: string | null;
    smtpHost?: string | null;
    smtpPort?: number | null;
    smtpUser?: string | null;
    smtpPasswordSecretRef?: string | null;
    smtpSecure?: boolean;
    actorAccountId: string;
  },
): Promise<PlatformEmailSettings> {
  if (!['disabled', 'outbox', 'smtp'].includes(input.mode)) {
    throw new TenantAccessError('EMAIL_MODE_INVALID', 'Invalid email mode');
  }
  if (input.mode === 'smtp') {
    if (!input.smtpHost?.trim() || !input.fromAddress?.trim()) {
      throw new TenantAccessError('EMAIL_SMTP_INCOMPLETE', 'SMTP mode requires host and from address');
    }
    if (input.smtpPasswordSecretRef) {
      const ref = input.smtpPasswordSecretRef.trim();
      if (!ref.startsWith('env:') && !ref.startsWith('file:')) {
        throw new TenantAccessError(
          'EMAIL_SECRET_REF_INVALID',
          'SMTP password must use env: or file: secret_ref',
        );
      }
    }
  }
  if (input.mode === 'outbox' && !input.fromAddress?.trim()) {
    // from optional for outbox; default applied at send time
  }

  await client.query(
    `INSERT INTO platform_email_settings (
       id, mode, from_address, smtp_host, smtp_port, smtp_user, smtp_password_secret_ref,
       smtp_secure, updated_at, updated_by_platform_account_id
     ) VALUES (
       1, $1, $2, $3, $4, $5, $6, $7, now(), $8
     )
     ON CONFLICT (id) DO UPDATE SET
       mode = EXCLUDED.mode,
       from_address = EXCLUDED.from_address,
       smtp_host = EXCLUDED.smtp_host,
       smtp_port = EXCLUDED.smtp_port,
       smtp_user = EXCLUDED.smtp_user,
       smtp_password_secret_ref = COALESCE(EXCLUDED.smtp_password_secret_ref, platform_email_settings.smtp_password_secret_ref),
       smtp_secure = EXCLUDED.smtp_secure,
       updated_at = now(),
       updated_by_platform_account_id = EXCLUDED.updated_by_platform_account_id`,
    [
      input.mode,
      input.fromAddress?.trim() || null,
      input.smtpHost?.trim() || null,
      input.smtpPort ?? null,
      input.smtpUser?.trim() || null,
      input.smtpPasswordSecretRef?.trim() || null,
      input.smtpSecure ?? true,
      input.actorAccountId,
    ],
  );

  await client.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, action, outcome, meta)
     VALUES ($1, 'platform_account', $2, 'platform.email.settings.update', 'ok', $3::jsonb)`,
    [
      newId(),
      input.actorAccountId,
      JSON.stringify({
        mode: input.mode,
        smtpHost: input.smtpHost ?? null,
        hasPasswordRef: Boolean(input.smtpPasswordSecretRef),
      }),
    ],
  );

  return getPlatformEmailSettings(client);
}
