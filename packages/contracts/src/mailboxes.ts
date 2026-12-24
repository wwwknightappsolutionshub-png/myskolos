import { EMAIL_PATTERN } from './sanitize.js';
import type { AppEnv } from './env.js';

export type MailboxEnv = Pick<
  AppEnv,
  'MAILBOX_CONNECT' | 'MAILBOX_NOREPLY' | 'MAILBOX_SUPPORT' | 'MAILBOX_ALERTS'
>;

function pickMailbox(raw: string | undefined | null): string | null {
  const v = raw?.trim();
  if (!v || !EMAIL_PATTERN.test(v)) return null;
  return v.toLowerCase();
}

/** Marketing contact form deliveries (inbox). */
const processMailboxEnv = (): MailboxEnv => process.env as unknown as MailboxEnv;

export function marketingContactMailbox(env: MailboxEnv = processMailboxEnv()): string | null {
  return pickMailbox(env.MAILBOX_CONNECT);
}

/** Transactional / system From address (password reset, invites, etc.). */
export function systemFromMailbox(env: MailboxEnv = processMailboxEnv()): string {
  return pickMailbox(env.MAILBOX_NOREPLY) ?? 'noreply@myskolos.com';
}

/** Tenant-facing support identity (templates, reply-to). */
export function tenantSupportMailbox(env: MailboxEnv = processMailboxEnv()): string {
  return pickMailbox(env.MAILBOX_SUPPORT) ?? 'support@myskolos.com';
}

export function tenantSupportMailto(env: MailboxEnv = processMailboxEnv()): string {
  return `mailto:${tenantSupportMailbox(env)}`;
}

/** Platform monitoring and security alert destination. */
export function monitoringAlertMailbox(env: MailboxEnv = processMailboxEnv()): string | null {
  return pickMailbox(env.MAILBOX_ALERTS);
}

/** SMTP password in `.env` only — referenced as `env:SMTP_PASSWORD` in control-plane settings. */
export function smtpPasswordSecretRefFromProcess(
  source: NodeJS.ProcessEnv = process.env,
): string | null {
  const secret = source.SMTP_PASSWORD?.trim();
  if (!secret) return null;
  return 'env:SMTP_PASSWORD';
}