/**
 * Client-side sanitize/validate helpers (mirror of contracts sanitize rules).
 * Server re-validates; never trust the browser alone.
 */

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function stripControlChars(value: string): string {
  return value.replace(CONTROL_CHARS, '');
}

export function sanitizeText(value: string, maxLen: number): string {
  return stripControlChars(value).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function sanitizeCode(value: string, maxLen: number): string {
  return stripControlChars(value)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, maxLen);
}

export function sanitizeEmail(value: string): string {
  return sanitizeText(value, 254).toLowerCase();
}

export function sanitizePhone(value: string): string {
  const cleaned = stripControlChars(value)
    .trim()
    .replace(/[^\d+()\-\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return /\d/.test(cleaned) ? cleaned : '';
}

export const SCHOOL_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,31}$/;
export const PHONE_PATTERN = /^[+()\d][\d+()\-\s]{5,38}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
