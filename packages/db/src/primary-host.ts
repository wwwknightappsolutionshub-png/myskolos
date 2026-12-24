/** Browser-safe Path A host helpers (no DB / Node server imports). */

export function slugifyTenantLabel(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

/** Target A: `{slug}.test.localhost` when suffix is `.localhost`; else `{slug}{suffix}`. */
export function composePrimaryHost(slug: string, trustedHostSuffix: string): string {
  const s = slugifyTenantLabel(slug);
  if (!s) return '';
  const suffix = trustedHostSuffix || '.localhost';
  if (suffix === '.localhost' || suffix.endsWith('.localhost')) {
    return `${s}.test.localhost`;
  }
  const normalized = suffix.startsWith('.') ? suffix : `.${suffix}`;
  return `${s}${normalized}`;
}