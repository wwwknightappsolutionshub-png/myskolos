/**
 * Only allow relative in-app redirects. Reject protocol-relative and absolute URLs.
 */
export function safeInternalRedirect(
  candidate: string | null | undefined,
  fallback = '/app',
): string {
  if (!candidate) return fallback;
  const value = candidate.trim();
  if (!value.startsWith('/')) return fallback;
  if (value.startsWith('//')) return fallback;
  if (value.includes('://')) return fallback;
  if (value.includes('\\')) return fallback;
  if (!value.startsWith('/app') && value !== '/welcome') return fallback;
  return value;
}
