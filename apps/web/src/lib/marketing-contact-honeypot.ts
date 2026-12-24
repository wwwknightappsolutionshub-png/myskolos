/** Honeypot field name — must stay empty (bots only). Kept separate so client forms avoid DB imports. */

export const CONTACT_HONEYPOT_FIELD = 'companyWebsite';

export function isContactHoneypotTripped(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const hp = (raw as Record<string, unknown>)[CONTACT_HONEYPOT_FIELD];
  return typeof hp === 'string' && hp.trim().length > 0;
}