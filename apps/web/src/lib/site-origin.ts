/**
 * Public marketing origin for canonical/OG/sitemap URLs.
 * OD-07 remains OPEN — never invent a production domain.
 * Prefer APP_PUBLIC_URL when it is a valid absolute http(s) URL.
 * Do not derive production canonicals from request Host / X-Forwarded-Host.
 */

const LOCAL_FALLBACK = 'http://localhost:3000';

export type MarketingOrigin = {
  origin: string;
  /** True only when APP_PUBLIC_URL is a non-loopback https origin. */
  productionConfigured: boolean;
  source: 'APP_PUBLIC_URL' | 'local_fallback';
};

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.localhost');
}

export function resolveMarketingOrigin(
  env: Record<string, string | undefined> = process.env,
): MarketingOrigin {
  const raw = env.APP_PUBLIC_URL?.trim();
  if (!raw) {
    return { origin: LOCAL_FALLBACK, productionConfigured: false, source: 'local_fallback' };
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { origin: LOCAL_FALLBACK, productionConfigured: false, source: 'local_fallback' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { origin: LOCAL_FALLBACK, productionConfigured: false, source: 'local_fallback' };
  }
  if (!parsed.hostname) {
    return { origin: LOCAL_FALLBACK, productionConfigured: false, source: 'local_fallback' };
  }
  const origin = parsed.origin;
  const productionConfigured = parsed.protocol === 'https:' && !isLoopbackHost(parsed.hostname);
  return { origin, productionConfigured, source: 'APP_PUBLIC_URL' };
}

export function absoluteMarketingUrl(
  pathname: string,
  env?: Record<string, string | undefined>,
): string {
  const { origin } = resolveMarketingOrigin(env);
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${origin}${path === '/' ? '/' : path}`;
}
