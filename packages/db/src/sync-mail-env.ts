import type { AppEnv } from '@myskolos/contracts';
import {
  monitoringAlertMailbox,
  smtpPasswordSecretRefFromProcess,
  systemFromMailbox,
} from '@myskolos/contracts';
import type { Pool } from 'pg';
import { upsertPlatformEmailSettings, type PlatformEmailMode } from './platform-email.js';

function resolveEmailMode(env: AppEnv): PlatformEmailMode | null {
  if (env.PLATFORM_EMAIL_MODE) return env.PLATFORM_EMAIL_MODE;
  if (env.SMTP_HOST?.trim()) return 'smtp';
  if (env.MAILBOX_NOREPLY?.trim()) return 'outbox';
  return null;
}

/**
 * Applies operator `.env` mailboxes + SMTP to the control plane on API boot.
 * Does not run when every mailbox/SMTP knob is unset, or when MAIL_ENV_SYNC=0.
 */
export async function syncMailboxesFromEnv(pool: Pool, env: AppEnv): Promise<void> {
  if (String(process.env.MAIL_ENV_SYNC ?? '1').trim() === '0') return;

  const hasMailbox =
    Boolean(env.MAILBOX_CONNECT) ||
    Boolean(env.MAILBOX_NOREPLY) ||
    Boolean(env.MAILBOX_SUPPORT) ||
    Boolean(env.MAILBOX_ALERTS);
  const hasSmtp = Boolean(env.SMTP_HOST?.trim());
  if (!hasMailbox && !hasSmtp && !env.PLATFORM_EMAIL_MODE) return;

  let mode = resolveEmailMode(env);
  if (mode) {
    let smtpPasswordRef = mode === 'smtp' ? smtpPasswordSecretRefFromProcess() : null;
    if (mode === 'smtp' && (!env.SMTP_HOST?.trim() || !smtpPasswordRef)) {
      mode = 'outbox';
      smtpPasswordRef = null;
    }
    await upsertPlatformEmailSettings(pool, {
      mode,
      fromAddress: systemFromMailbox(env),
      smtpHost: env.SMTP_HOST?.trim() || null,
      smtpPort: env.SMTP_PORT ?? (env.SMTP_HOST ? 587 : null),
      smtpUser: env.SMTP_USER?.trim() || null,
      smtpPasswordSecretRef: smtpPasswordRef,
      smtpSecure: env.SMTP_SECURE !== '0',
      actorAccountId: null,
    }).catch(() => {
      /* Boot sync is best-effort until operator finishes SMTP credentials. */
    });
  }

  const alertTo = monitoringAlertMailbox(env);
  if (alertTo) {
    await pool.query(
      `INSERT INTO platform_infra_settings (key, public_config, status, status_detail, updated_at)
       VALUES (
         'monitoring',
         $1::jsonb,
         'saved',
         'Alert mailbox loaded from environment. Delivery still requires SMTP/outbox to be operational.',
         now()
       )
       ON CONFLICT (key) DO UPDATE SET
         public_config = EXCLUDED.public_config,
         status = 'saved',
         status_detail = EXCLUDED.status_detail,
         updated_at = now()`,
      [
        JSON.stringify({
          destination: 'central_email',
          alertEmail: alertTo,
        }),
      ],
    );
  }
}