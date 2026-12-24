import { createHash } from 'node:crypto';
import { canonicalMarketingEmail, sanitizeMarketingTextField } from '@myskolos/db/marketing-leads';

export type ContactInput = {
  name: string;
  email: string;
  organisation: string;
  message: string;
};

export type ContactValidation =
  | { ok: true; value: ContactInput }
  | { ok: false; fieldErrors: Record<string, string> };

const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX = 5;
const hits = new Map<string, number[]>();

/** Honeypot field name — must stay empty (bots only). */
export const CONTACT_HONEYPOT_FIELD = 'companyWebsite';

export function isContactHoneypotTripped(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const hp = (raw as Record<string, unknown>)[CONTACT_HONEYPOT_FIELD];
  return typeof hp === 'string' && hp.trim().length > 0;
}

export function validateContactInput(raw: unknown): ContactValidation {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, fieldErrors: { form: 'Invalid request body.' } };
  }
  const body = raw as Record<string, unknown>;

  const nameRaw = typeof body.name === 'string' ? body.name : '';
  const emailRaw = typeof body.email === 'string' ? body.email : '';
  const orgRaw = typeof body.organisation === 'string' ? body.organisation : '';
  const messageRaw = typeof body.message === 'string' ? body.message : '';

  const fieldErrors: Record<string, string> = {};

  const name = sanitizeMarketingTextField(nameRaw, { min: 2, max: 120 });
  if (!name) fieldErrors.name = 'Name must be between 2 and 120 ASCII characters.';

  const email = canonicalMarketingEmail(emailRaw);
  if (!email) fieldErrors.email = 'Enter a valid email address without + aliases or special characters.';

  const organisation = sanitizeMarketingTextField(orgRaw, { min: 2, max: 160 });
  if (!organisation) {
    fieldErrors.organisation = 'Organisation must be between 2 and 160 ASCII characters.';
  }

  const message = sanitizeMarketingTextField(messageRaw, { min: 10, max: 2000 });
  if (!message) fieldErrors.message = 'Message must be between 10 and 2000 ASCII characters.';

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    value: { name: name!, email: email!, organisation: organisation!, message: message! },
  };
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