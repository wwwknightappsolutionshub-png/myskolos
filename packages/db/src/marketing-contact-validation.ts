/**
 * Pure marketing contact field rules (safe for Next.js client bundles).
 */

export function canonicalMarketingEmail(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254) return null;
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(domain)) return null;
  if (!/^[a-z0-9._-]+$/.test(local)) return null;
  if (local.includes('+')) return null;
  if (local.startsWith('.') || local.endsWith('.')) return null;
  return `${local}@${domain}`;
}

/**
 * Optional WhatsApp / phone (digits, spaces, hyphen, plus); ASCII only.
 * Empty input returns '' — invalid non-empty input returns null.
 */
export function sanitizeMarketingPhoneField(raw: string, opts: { max: number }): string | null {
  const folded = raw.normalize('NFKC');
  const cleaned = folded
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length > opts.max) return null;
  if (!/^[0-9+][0-9+\-\s().]{6,}$/.test(cleaned)) return null;
  const digitCount = cleaned.replace(/\D/g, '').length;
  if (digitCount < 7 || digitCount > 15) return null;
  return cleaned.replace(/\s+/g, ' ');
}

export function sanitizeMarketingTextField(
  raw: string,
  opts: { min: number; max: number },
): string | null {
  const folded = raw.normalize('NFKC');
  const cleaned = folded
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < opts.min || cleaned.length > opts.max) return null;
  if (/[<>]/.test(cleaned)) return null;
  return cleaned;
}