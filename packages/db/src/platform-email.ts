/**
 * Control-plane transactional email settings (singleton).
 * Modes are provider-neutral: disabled | outbox | smtp.
 * Never store raw SMTP passwords — only secret_ref (env: / file:).
 */
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import {
  openStoredProviderCredential,
  rewriteLegacyProviderCredential,
  sealOptionalProviderCredential,
  withControlTransaction,
  writeCredentialAudit,
} from './provider-credential-security.js';

type ControlClient = Pool | PoolClient;

export type PlatformEmailMode = 'disabled' | 'outbox' | 'smtp';

export interface PlatformEmailSettings {
  mode: PlatformEmailMode;
  fromAddress: string | null;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpUser: string | null;
  smtpPasswordSecretRef: string | null;
  smtpPasswordConfigured: boolean;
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
    smtpPasswordSecretRef: null,
    smtpPasswordConfigured: row.smtp_password_secret_ref != null && String(row.smtp_password_secret_ref) !== '',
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
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    return {
      mode: 'disabled',
      fromAddress: null,
      smtpHost: null,
      smtpPort: null,
      smtpUser: null,
      smtpPasswordSecretRef: null,
      smtpPasswordConfigured: false,
      smtpSecure: true,
      updatedAt: new Date(0).toISOString(),
      updatedByPlatformAccountId: null,
    };
  }
  return mapRow(row);
}

/** Open the SMTP secret reference for delivery only. Ordinary settings reads do not call this. */
export async function loadPlatformEmailPasswordRef(client: ControlClient): Promise<string | null> {
  const result = await client.query(
    `SELECT smtp_password_secret_ref FROM platform_email_settings WHERE id = 1`,
  );
  const stored = result.rows[0]?.smtp_password_secret_ref;
  if (stored == null || String(stored) === '') return null;
  const previous = String(stored);
  const opened = openStoredProviderCredential(previous);
  if (opened.legacy) {
    await rewriteLegacyProviderCredential(
      client,
      `UPDATE platform_email_settings
       SET smtp_password_secret_ref = $1
       WHERE id = 1 AND smtp_password_secret_ref = $2`,
      opened.sealed,
      previous,
    );
  }
  return opened.value;
}

/** Public view — never returns secret_ref values to clients as secrets; ref path only. */
export function toPublicEmailSettings(settings: PlatformEmailSettings) {
  return {
    mode: settings.mode,
    fromAddress: settings.fromAddress,
    smtpHost: settings.smtpHost,
    smtpPort: settings.smtpPort,
    smtpUser: settings.smtpUser,
    smtpPasswordSecretRefConfigured: settings.smtpPasswordConfigured,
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
    actorAccountId: string | null;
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
        await writeCredentialAudit(client, {
          actorId: input.actorAccountId,
          action: 'platform.email.settings.update',
          outcome: 'failed',
          target: 'platform_email_settings',
          targetId: '1',
          code: 'EMAIL_SECRET_REF_INVALID',
        });
        throw new TenantAccessError(
          'EMAIL_SECRET_REF_INVALID',
          'SMTP password must use env: or file: secret_ref',
        );
      }
    }
  }
  let sealedPassword: string | null;
  try {
    sealedPassword = sealOptionalProviderCredential(input.smtpPasswordSecretRef);
  } catch (err) {
    await writeCredentialAudit(client, {
      actorId: input.actorAccountId,
      action: 'platform.email.settings.update',
      outcome: 'failed',
      target: 'platform_email_settings',
      targetId: '1',
      code: err instanceof TenantAccessError ? err.code : 'ENCRYPTION_KEY_MISSING',
    });
    throw err;
  }
  if (input.mode === 'outbox' && !input.fromAddress?.trim()) {
    // from optional for outbox; default applied at send time
  }

  await withControlTransaction(client, async (tx) => {
    await tx.query(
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
        sealedPassword,
        input.smtpSecure ?? true,
        input.actorAccountId,
      ],
    );
    await writeCredentialAudit(tx, {
      actorId: input.actorAccountId,
      action: 'platform.email.settings.update',
      outcome: 'ok',
      target: 'platform_email_settings',
      targetId: '1',
      code: input.smtpPasswordSecretRef?.trim() ? 'secret_replaced' : null,
    });
  });

  return getPlatformEmailSettings(client);
}
