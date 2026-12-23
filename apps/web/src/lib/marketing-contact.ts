import { createHash } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export type ContactInput = {
  name: string;
  email: string;
  organisation: string;
  message: string;
};

export type ContactValidation =
  { ok: true; value: ContactInput } | { ok: false; fieldErrors: Record<string, string> };

const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX = 5;
const hits = new Map<string, number[]>();

export function validateContactInput(raw: unknown): ContactValidation {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, fieldErrors: { form: 'Invalid request body.' } };
  }
  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const organisation = typeof body.organisation === 'string' ? body.organisation.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (name.length < 2 || name.length > 120) {
    fieldErrors.name = 'Name must be between 2 and 120 characters.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    fieldErrors.email = 'Enter a valid email address.';
  }
  if (organisation.length < 2 || organisation.length > 160) {
    fieldErrors.organisation = 'Organisation must be between 2 and 160 characters.';
  }
  if (message.length < 10 || message.length > 2000) {
    fieldErrors.message = 'Message must be between 10 and 2000 characters.';
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }
  return { ok: true, value: { name, email, organisation, message } };
}

export function consumeContactRateLimit(key: string, now = Date.now()): boolean {
  const prior = (hits.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (prior.length >= RATE_MAX) {
    hits.set(key, prior);
    return false;
  }
  prior.push(now);
  hits.set(key, prior);
  return true;
}

/**
 * Local-only inquiry inbox under `.data/` (outside public web root).
 * Not email delivery. Production outbound contact remains blocked until OD-12/OD-20
 * approve a channel. Disabled when MARKETING_CONTACT_INBOX=0.
 */
export async function appendLocalContactInquiry(
  value: ContactInput,
  meta: { ipHash: string },
): Promise<'ACCEPTED_LOCAL' | 'DISABLED'> {
  if (process.env.MARKETING_CONTACT_INBOX === '0') {
    return 'DISABLED';
  }
  const root = process.env.PRIVATE_FILE_ROOT?.trim() || join(process.cwd(), '.data');
  const dir = join(root, 'marketing-inquiries');
  await mkdir(dir, { recursive: true });
  const line = JSON.stringify({
    at: new Date().toISOString(),
    ipHash: meta.ipHash,
    name: value.name,
    email: value.email,
    organisation: value.organisation,
    message: value.message,
    delivery: 'local_inbox_only',
  });
  await appendFile(join(dir, 'inquiries.jsonl'), `${line}\n`, 'utf8');
  return 'ACCEPTED_LOCAL';
}

export function hashContactIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

function parseOriginAllowlist(): string[] {
  const raw = process.env.WEB_ORIGIN_ALLOWLIST?.trim()
    ? process.env.WEB_ORIGIN_ALLOWLIST.split(',')
    : [process.env.APP_PUBLIC_URL ?? ''];
  return raw
    .map((s) => s.trim())
    .filter(Boolean)
    .map((origin) => {
      try {
        return new URL(origin).origin;
      } catch {
        return '';
      }
    })
    .filter(Boolean);
}

/** Fail closed in production: browser contact posts must come from an allowlisted origin. */
export function isMarketingContactOriginAllowed(request: Request): boolean {
  const allow = parseOriginAllowlist();
  if (allow.length === 0 && process.env.NODE_ENV === 'production') return false;

  const origin = request.headers.get('origin');
  if (origin) {
    try {
      return allow.includes(new URL(origin).origin);
    } catch {
      return false;
    }
  }
  const referer = request.headers.get('referer');
  if (referer) {
    try {
      return allow.includes(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  return process.env.NODE_ENV !== 'production';
}
