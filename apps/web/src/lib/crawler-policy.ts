import type { NextRequest } from 'next/server';
import { MARKETING_CMS_ADMIN_PATH } from './marketing-cms-admin-path';
import {
  PLATFORM_AUTH_LOGIN_API_RETIRED,
  SCHOOL_AUTH_LOGIN_API_RETIRED,
  SENSITIVE_AUTH_POST_PATHS,
} from './auth-api-paths';

/** HTML routes that must never be indexed or offered to crawlers/scanners. */
export const PRIVATE_HTML_PREFIXES = [
  '/app',
  '/platform',
  '/welcome',
  '/engine',
  '/onboarding',
  '/staff/invitations',
  MARKETING_CMS_ADMIN_PATH,
  '/payload',
] as const;

const WELCOME_STRICT_PREFIXES = ['/welcome', '/engine/welcome'] as const;

const CRAWLER_UA =
  /googlebot|bingbot|slurp|duckduckbot|baiduspider|yandexbot|applebot|petalbot|bytespider|semrushbot|ahrefsbot|mj12bot|dotbot|rogerbot|screaming\s*frog|gptbot|chatgpt-user|claudebot|anthropic-ai|perplexitybot|amazonbot|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|discordbot|curl\/|wget\/|python-requests|aiohttp|httpx\/|go-http-client|java\/|okhttp|scrapy|libwww|httpclient|nuclei|zgrab|masscan|nikto|sqlmap|dirbuster|gobuster|wpscan/i;

const RETIRED_AUTH_API_SUFFIXES = [
  SCHOOL_AUTH_LOGIN_API_RETIRED,
  PLATFORM_AUTH_LOGIN_API_RETIRED,
] as const;

export function isPrivateHtmlRoute(pathname: string): boolean {
  if (pathname.startsWith('/api/')) return true;
  return PRIVATE_HTML_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isWelcomeStrictRoute(pathname: string): boolean {
  return WELCOME_STRICT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isRetiredAuthApiPath(pathname: string): boolean {
  return (RETIRED_AUTH_API_SUFFIXES as readonly string[]).includes(pathname);
}

export function isKnownCrawlerUserAgent(userAgent: string | null): boolean {
  const ua = (userAgent ?? '').trim();
  if (!ua) return false;
  if (CRAWLER_UA.test(ua)) return true;
  if (ua.length < 12) return false;
  return false;
}

/** Non-browser document loads often omit Sec-Fetch on automated clients. */
export function lacksBrowserNavigationSignals(req: NextRequest): boolean {
  if (req.headers.get('rsc') || req.headers.get('next-router-prefetch')) return false;
  const mode = req.headers.get('sec-fetch-mode');
  const dest = req.headers.get('sec-fetch-dest');
  const site = req.headers.get('sec-fetch-site');
  return !mode && !dest && !site;
}

/** True when an automated client should not receive private HTML (403 at the edge). */
export function shouldDenyAutomatedHtmlAccess(req: NextRequest): boolean {
  const pathname = req.nextUrl.pathname;
  if (!isPrivateHtmlRoute(pathname)) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (req.headers.get('rsc') || req.headers.get('next-router-prefetch')) return false;

  const ua = req.headers.get('user-agent');
  if (isKnownCrawlerUserAgent(ua)) return true;

  // Welcome surfaces: block headless clients, not normal navigations missing optional Sec-Fetch.
  if (isWelcomeStrictRoute(pathname)) {
    if (!ua?.trim()) return true;
    if (lacksBrowserNavigationSignals(req) && isKnownAutomatedOrHeadlessUa(ua)) return true;
  }

  return false;
}

/** Block scanners probing retired credential POST URLs at the edge. */
export function shouldDenyRetiredAuthApi(req: NextRequest): boolean {
  if (!isRetiredAuthApiPath(req.nextUrl.pathname)) return false;
  return true;
}

/** Block scripted POSTs to credential endpoints proxied through Next. */
export function shouldDenyAutomatedAuthPost(req: NextRequest): boolean {
  if (req.method !== 'POST') return false;
  const pathname = req.nextUrl.pathname;
  if (!(SENSITIVE_AUTH_POST_PATHS as readonly string[]).includes(pathname)) return false;
  const ua = req.headers.get('user-agent');
  if (!ua?.trim()) return true;
  return isKnownCrawlerUserAgent(ua) || isKnownAutomatedOrHeadlessUa(ua);
}

function isKnownAutomatedOrHeadlessUa(ua: string): boolean {
  return CRAWLER_UA.test(ua);
}

export const PRIVATE_ROBOTS_HEADER = 'noindex, nofollow, noarchive, nosnippet, noimageindex';