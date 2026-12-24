/**
 * Client-side ASCII-only input guards (mirror server marketing-contact-validation rules).
 */

export function clampAsciiInput(raw: string, maxLength: number): string {
  return raw
    .normalize('NFKC')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .slice(0, maxLength);
}

export function clampAsciiSlug(raw: string, maxLength = 64): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .replace(/--+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLength);
}

export function clampAsciiPhone(raw: string, maxLength = 24): string {
  return raw
    .normalize('NFKC')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[^\d+\-\s()]/g, '')
    .slice(0, maxLength);
}