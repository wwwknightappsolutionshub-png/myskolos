import { createHash } from 'node:crypto';
import {
  canonicalMarketingEmail,
  sanitizeMarketingPhoneField,
  sanitizeMarketingTextField,
} from '@myskolos/db/marketing-contact-validation';
export { CONTACT_HONEYPOT_FIELD, isContactHoneypotTripped } from './marketing-contact-honeypot';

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

export type EarlyAccessValidation =
  | { ok: true; value: { email: string; whatsapp: string } }
  | { ok: false; fieldErrors: Record<string, string> };

export function validateEarlyAccessInput(raw: unknown): EarlyAccessValidation {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, fieldErrors: { form: 'Invalid request body.' } };
  }
  const body = raw as Record<string, unknown>;
  const emailRaw = typeof body.email === 'string' ? body.email : '';
  const whatsappRaw = typeof body.whatsapp === 'string' ? body.whatsapp : '';

  const fieldErrors: Record<string, string> = {};
  const email = canonicalMarketingEmail(emailRaw);
  if (!email) {
    fieldErrors.email =
      'Enter a valid school email without + aliases or non-English characters.';
  }

  let whatsapp = '';
  if (whatsappRaw.trim()) {
    const phone = sanitizeMarketingPhoneField(whatsappRaw, { max: 24 });
    if (phone === null) {
      fieldErrors.whatsapp = 'Enter a valid phone number using digits only (7–15 digits).';
    } else {
      whatsapp = phone;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return { ok: true, value: { email: email!, whatsapp } };
}

export function earlyAccessToContactLead(value: { email: string; whatsapp: string }): ContactInput {
  const local = value.email.split('@')[0] ?? 'lead';
  const name =
    sanitizeMarketingTextField(local.replace(/[._-]+/g, ' '), { min: 2, max: 120 }) ?? 'Early access';
  const message =
    value.whatsapp.trim().length > 0
      ? `Early access waitlist. WhatsApp: ${value.whatsapp}`
      : 'Early access waitlist signup.';
  return {
    name,
    email: value.email,
    organisation: 'Early access waitlist',
    message,
  };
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