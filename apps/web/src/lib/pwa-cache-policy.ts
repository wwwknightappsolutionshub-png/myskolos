/**
 * Slice 3 — what the service worker may keep on the device.
 * Fail-closed: school HTML, APIs, sessions, and other origins are never cached.
 */

import { MARKETING_CMS_ADMIN_PATH } from './marketing-cms-admin-path';

export const PWA_CACHE_NAME = 'myskolos-public-v4';

export const PWA_THEME_COLOR = '#00203F';

/** Path prefixes that must always hit the network (tenant/session/control-plane). */
export const PWA_NEVER_CACHE_PREFIXES = [
  '/api/',
  '/app/',
  '/platform/',
  MARKETING_CMS_ADMIN_PATH,
  '/welcome',
  '/engine/',
  '/onboarding',
  '/payload',
] as const;

export const PWA_STATIC_CACHE_PREFIXES = ['/pwa/', '/_next/static/'] as const;

export const PWA_OFFLINE_PATH = '/offline';

export function pathMatchesPrefix(pathname: string, prefix: string): boolean {
  const path = pathname.split('?')[0] || '/';
  if (prefix.endsWith('/')) return path === prefix.slice(0, -1) || path.startsWith(prefix);
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function pwaNeverCachePath(pathname: string): boolean {
  return PWA_NEVER_CACHE_PREFIXES.some((prefix) => pathMatchesPrefix(pathname, prefix));
}

export function pwaMayCacheAsStatic(pathname: string): boolean {
  const path = pathname.split('?')[0] || '/';
  if (path === PWA_OFFLINE_PATH) return true;
  return PWA_STATIC_CACHE_PREFIXES.some((prefix) => pathMatchesPrefix(path, prefix));
}

export type PwaFetchClass = 'network-only' | 'static-cache';

/**
 * Classify a request for the service worker.
 * Cross-origin and private school routes stay network-only (no shared cache).
 */
export function classifyPwaRequest(requestUrl: string, workerOrigin: string): PwaFetchClass {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return 'network-only';
  }
  let origin: URL;
  try {
    origin = new URL(workerOrigin);
  } catch {
    return 'network-only';
  }
  if (url.origin !== origin.origin) return 'network-only';
  if (pwaNeverCachePath(url.pathname)) return 'network-only';
  if (pwaMayCacheAsStatic(url.pathname)) return 'static-cache';
  return 'network-only';
}
