/**
 * Provider-neutral transactional email dispatch.
 * Modes from platform_email_settings: disabled | outbox | smtp.
 * outbox = Target A lab sink under PRIVATE_FILE_ROOT/email-outbox (not production delivery proof).
 * smtp = generic SMTP via nodemailer (no named ESP).
 */
import { mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createLogger } from '@myskolos/observability';
import {
  getPlatformEmailSettings,
  loadPlatformEmailPasswordRef,
  getPlatformEmailTemplateBySystemKey,
  renderPlatformEmailTemplate,
  resolveSecretRef,
  type PlatformEmailSettings,
  type PlatformEmailSystemKey,
  type RenderedEmail,
} from '@myskolos/db';
import { systemFromMailbox } from '@myskolos/contracts';
import type { Pool } from 'pg';
import nodemailer from 'nodemailer';

const log = createLogger('email-dispatch');

export type DispatchResult =
  | { status: 'skipped'; reason: 'disabled' | 'no_recipient' | 'disabled_by_school' | 'disabled_by_platform' }
  | { status: 'outbox'; path: string }
  | { status: 'smtp_sent'; messageId?: string }
  | { status: 'failed'; code: string; message: string };

export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  /** Optional HTML body (branded templates). Outbox + SMTP. */
  html?: string;
  /** Never log full body if it may contain tokens — caller should keep text minimal. */
  purpose: string;
  /** When false, the school's own email switch blocks this notice. Password reset omits it. */
  schoolEnabled?: boolean;
  /** When set, the platform per-school email gate is enforced. Password reset omits it. */
  tenantId?: string;
}

const OUTBOX_ID = /^[A-Za-z0-9._-]+\.json$/;
const OUTBOX_NOTE = 'Lab outbox listing — not production email delivery evidence';
const OUTBOX_LIST_LIMIT = 50;

function outboxRoot(): string {
  const base = process.env.PRIVATE_FILE_ROOT?.trim() || join(process.cwd(), '.data', 'private-files');
  return join(base, 'email-outbox');
}

export function parseOutboxId(raw: string): string | null {
  const id = String(raw ?? '').trim();
  if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) return null;
  if (!OUTBOX_ID.test(id)) return null;
  if (basename(id) !== id) return null;
  return id;
}

export type EmailOutboxListItem = {
  id: string;
  createdAt: string | null;
  purpose: string | null;
  from: string | null;
  to: string | null;
  subject: string | null;
};

type OutboxFile = {
  createdAt?: unknown;
  purpose?: unknown;
  from?: unknown;
  to?: unknown;
  subject?: unknown;
  text?: unknown;
  html?: unknown;
};

function mapOutboxMeta(id: string, parsed: OutboxFile): EmailOutboxListItem {
  return {
    id,
    createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : null,
    purpose: typeof parsed.purpose === 'string' ? parsed.purpose : null,
    from: typeof parsed.from === 'string' ? parsed.from : null,
    to: typeof parsed.to === 'string' ? parsed.to : null,
    subject: typeof parsed.subject === 'string' ? parsed.subject : null,
  };
}

function readOutboxJson(id: string): OutboxFile | null {
  const safe = parseOutboxId(id);
  if (!safe) return null;
  const full = join(outboxRoot(), safe);
  if (!existsSync(full)) return null;
  try {
    return JSON.parse(readFileSync(full, 'utf8')) as OutboxFile;
  } catch {
    return null;
  }
}

/** Platform-operator list. Metadata only — reset tokens stay out of the index. */
export function listEmailOutbox(limit = OUTBOX_LIST_LIMIT): {
  items: EmailOutboxListItem[];
  note: string;
} {
  const dir = outboxRoot();
  if (!existsSync(dir)) return { items: [], note: OUTBOX_NOTE };
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((name) => parseOutboxId(name));
  } catch {
    return { items: [], note: OUTBOX_NOTE };
  }
  names.sort((a, b) => b.localeCompare(a));
  const items: EmailOutboxListItem[] = [];
  for (const name of names) {
    if (items.length >= limit) break;
    const parsed = readOutboxJson(name);
    if (!parsed) continue;
    items.push(mapOutboxMeta(name, parsed));
  }
  return { items, note: OUTBOX_NOTE };
}

export function readEmailOutboxMessage(rawId: string):
  | { status: 'invalid' }
  | { status: 'not_found' }
  | {
      status: 'ok';
      item: EmailOutboxListItem & { text: string | null; html: string | null; note: string };
    } {
  const safe = parseOutboxId(rawId);
  if (!safe) return { status: 'invalid' };
  const parsed = readOutboxJson(safe);
  if (!parsed) return { status: 'not_found' };
  return {
    status: 'ok',
    item: {
      ...mapOutboxMeta(safe, parsed),
      text: typeof parsed.text === 'string' ? parsed.text : null,
      html: typeof parsed.html === 'string' ? parsed.html : null,
      note: OUTBOX_NOTE,
    },
  };
}

export async function dispatchTransactionalEmail(
  controlPool: Pool,
  message: OutboundEmail,
): Promise<DispatchResult> {
  const to = message.to.trim();
  if (!to) return { status: 'skipped', reason: 'no_recipient' };
  const accountRecovery = message.purpose === 'password_reset' || message.purpose === 'magic_link';
  if (message.schoolEnabled === false && !accountRecovery) {
    return { status: 'skipped', reason: 'disabled_by_school' };
  }
  if (message.tenantId && !accountRecovery) {
    const gate = await controlPool.query(
      `SELECT platform_email_allowed FROM tenants WHERE id = $1`,
      [message.tenantId],
    );
    if (gate.rows[0] && gate.rows[0].platform_email_allowed === false) {
      return { status: 'skipped', reason: 'disabled_by_platform' };
    }
  }

  let settings: PlatformEmailSettings;
  try {
    settings = await getPlatformEmailSettings(controlPool);
  } catch (err) {
    log.error({ err: String(err), purpose: message.purpose }, 'email_settings_load_failed');
    return { status: 'failed', code: 'EMAIL_SETTINGS_UNAVAILABLE', message: 'settings load failed' };
  }

  if (settings.mode === 'disabled') {
    log.info({ purpose: message.purpose }, 'email_skipped_disabled');
    return { status: 'skipped', reason: 'disabled' };
  }

  const from = settings.fromAddress?.trim() || systemFromMailbox();

  if (settings.mode === 'outbox') {
    try {
      const dir = outboxRoot();
      mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const path = join(dir, `${stamp}-${message.purpose.replace(/[^a-z0-9_-]/gi, '_')}.json`);
      writeFileSync(
        path,
        `${JSON.stringify(
          {
            createdAt: new Date().toISOString(),
            purpose: message.purpose,
            from,
            to,
            subject: message.subject,
            text: message.text,
            html: message.html ?? null,
            note: 'OUTBOX ONLY — not production email delivery evidence',
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
      log.info({ purpose: message.purpose, path }, 'email_outbox_written');
      return { status: 'outbox', path };
    } catch (err) {
      log.error({ err: String(err), purpose: message.purpose }, 'email_outbox_failed');
      return { status: 'failed', code: 'EMAIL_OUTBOX_FAILED', message: 'outbox write failed' };
    }
  }

  // smtp
  if (!settings.smtpHost) {
    return { status: 'failed', code: 'EMAIL_SMTP_INCOMPLETE', message: 'smtp host missing' };
  }
  let password: string | undefined;
  try {
    const passwordRef = await loadPlatformEmailPasswordRef(controlPool);
    if (passwordRef) password = resolveSecretRef(passwordRef);
  } catch {
    return { status: 'failed', code: 'EMAIL_SECRET_UNRESOLVED', message: 'smtp secret_ref failed' };
  }

  try {
    const transport = nodemailer.createTransport({
      host: settings.smtpHost,
      port: settings.smtpPort ?? (settings.smtpSecure ? 465 : 587),
      secure: settings.smtpSecure,
      auth: settings.smtpUser
        ? { user: settings.smtpUser, pass: password ?? '' }
        : undefined,
    });
    const info = await transport.sendMail({
      from,
      to,
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
    });
    log.info({ purpose: message.purpose, messageId: info.messageId }, 'email_smtp_sent');
    return { status: 'smtp_sent', messageId: info.messageId };
  } catch (err) {
    log.error({ err: String(err), purpose: message.purpose }, 'email_smtp_failed');
    return { status: 'failed', code: 'EMAIL_SMTP_FAILED', message: 'smtp send failed' };
  }
}

export function schoolAppBase(schoolHost: string): string {
  const host = schoolHost.replace(/\/$/, '');
  const scheme = host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https';
  return host.includes('://') ? host : `${scheme}://${host}`;
}

export function platformAppBase(appPublicUrl: string): string {
  return appPublicUrl.replace(/\/$/, '');
}

/** Build platform-admin password-reset body. Token for delivery only — never log token. */
export function buildPlatformPasswordResetEmail(input: {
  appPublicUrl: string;
  token: string;
  ttlMinutes: number;
}): { subject: string; text: string } {
  const url = `${platformAppBase(input.appPublicUrl)}/engine/welcome/reset?token=${encodeURIComponent(input.token)}`;
  return {
    subject: 'MySkolOS platform password reset',
    text: [
      'A password reset was requested for your platform administrator account.',
      '',
      `Open this link within ${input.ttlMinutes} minutes: ${url}`,
      '',
      'MFA stays enabled — you will still need your authenticator after choosing a new password.',
      '',
      'If you did not request this, you can ignore this message.',
      'This message was generated by MySkolOS. Do not share the link.',
    ].join('\n'),
  };
}

/** Build school password-reset body. Token included only for delivery channel — never log token. */
export function buildPasswordResetEmail(input: {
  schoolHost: string;
  token: string;
}): { subject: string; text: string } {
  const url = `${schoolAppBase(input.schoolHost)}/welcome/reset?token=${encodeURIComponent(input.token)}`;
  return {
    subject: 'MySkolOS password reset',
    text: [
      'A password reset was requested for your school account.',
      '',
      `Open this link within 30 minutes: ${url}`,
      '',
      'If you did not request this, you can ignore this message.',
      'This message was generated by MySkolOS. Do not share the link.',
    ].join('\n'),
  };
}

/** Build school magic sign-in body. Token for delivery only — never log token. */
export function buildMagicLinkEmail(input: {
  schoolHost: string;
  token: string;
}): { subject: string; text: string } {
  const url = `${schoolAppBase(input.schoolHost)}/welcome/magic?token=${encodeURIComponent(input.token)}`;
  return {
    subject: 'MySkolOS sign-in link',
    text: [
      'Use this link to continue signing in to your school account.',
      '',
      `Open within 5 minutes: ${url}`,
      '',
      'You may still need your authenticator code after opening the link.',
      'If you did not request this, you can ignore this message.',
      'Do not share the link.',
    ].join('\n'),
  };
}

/** Autoresponse to marketing site contact submissions. */
export function buildMarketingLeadWelcomeEmail(input: {
  leadName: string;
  organisation: string;
  leadEmail: string;
  marketingUrl: string;
}): { subject: string; text: string } {
  return {
    subject: "We've received your interest — you will be welcome shortly",
    text: [
      `Hello ${input.leadName},`,
      '',
      "We've received your interest. You will be welcome shortly.",
      '',
      `We will follow up about ${input.organisation} at ${input.leadEmail}.`,
      '',
      `Learn more: ${input.marketingUrl}`,
    ].join('\n'),
  };
}

/** Branded school-owner welcome after platform provisioning. Never log the token. */
export function buildOwnerWelcomeEmail(input: {
  schoolHost: string;
  schoolName: string;
  ownerName: string;
  token: string;
}): { subject: string; text: string; html?: string; activateUrl: string } {
  const url = `${schoolAppBase(input.schoolHost)}/welcome/activate?token=${encodeURIComponent(input.token)}`;
  return {
    activateUrl: url,
    subject: `Welcome to MySkolOS — activate ${input.schoolName}`,
    text: [
      `Hello ${input.ownerName},`,
      '',
      `Welcome to MySkolOS. Your school "${input.schoolName}" is ready to activate.`,
      '',
      'Create your school-owner password using this secure link (valid for 7 days):',
      url,
      '',
      'After you set your password you will continue into school onboarding.',
      'If you did not expect this message, contact your MySkolOS platform provider.',
      'Do not share this link.',
    ].join('\n'),
  };
}

/** Welcome a school staff member to set their password. Never log the token. */
export function buildStaffWelcomeEmail(input: {
  schoolHost: string;
  staffName: string;
  roleLabel: string;
  token: string;
}): { subject: string; text: string; activateUrl: string } {
  const url = `${schoolAppBase(input.schoolHost)}/staff/invitations/${encodeURIComponent(input.token)}`;
  return {
    activateUrl: url,
    subject: 'Welcome to MySkolOS — create your staff password',
    text: [
      `Hello ${input.staffName},`,
      '',
      `You have been added as ${input.roleLabel} on MySkolOS.`,
      'Create your password with this link (valid 7 days) so you can sign in to the staff portal:',
      url,
      '',
      'Do not share this link. If you did not expect this message, contact your school office.',
    ].join('\n'),
  };
}

/** Load + render a system template; null if missing (caller may fall back). */
export async function renderSystemEmailTemplate(
  controlPool: Pool,
  systemKey: PlatformEmailSystemKey,
  vars: Record<string, string>,
): Promise<RenderedEmail | null> {
  const template = await getPlatformEmailTemplateBySystemKey(controlPool, systemKey);
  if (!template) return null;
  return renderPlatformEmailTemplate(template, vars);
}
