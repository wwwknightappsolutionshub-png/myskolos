/**
 * Shared string sanitizers for form → API payloads.
 * Strips control chars, trims, and normalises common identity fields.
 */

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function stripControlChars(value: string): string {
  return value.replace(CONTROL_CHARS, '');
}

/** Trim + collapse internal whitespace; empty → null when nullable. */
export function sanitizeText(value: string | null | undefined, maxLen: number): string | null {
  if (value == null) return null;
  const cleaned = stripControlChars(String(value)).replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

export function sanitizeRequiredText(value: string | null | undefined, maxLen: number): string {
  const cleaned = sanitizeText(value, maxLen);
  if (!cleaned) throw new Error('REQUIRED_TEXT');
  return cleaned;
}

/** School / campus short codes: uppercase A–Z, 0–9, hyphen; max length. */
export function sanitizeCode(
  value: string | null | undefined,
  maxLen: number,
): string | null {
  if (value == null) return null;
  const cleaned = stripControlChars(String(value))
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

export function sanitizeEmail(value: string | null | undefined): string | null {
  const cleaned = sanitizeText(value, 254);
  if (!cleaned) return null;
  return cleaned.toLowerCase();
}

/** Keep digits and common phone punctuation; collapse spaces. */
export function sanitizePhone(value: string | null | undefined): string | null {
  if (value == null) return null;
  const cleaned = stripControlChars(String(value))
    .trim()
    .replace(/[^\d+()\-\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || !/\d/.test(cleaned)) return null;
  return cleaned.slice(0, 40);
}

export function sanitizeCountryCode(value: string | null | undefined): string | null {
  if (value == null || value === '') return null;
  const cleaned = stripControlChars(String(value)).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cleaned)) return null;
  return cleaned;
}

export const SCHOOL_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,31}$/;
export const PHONE_PATTERN = /^[+()\d][\d+()\-\s]{5,38}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
