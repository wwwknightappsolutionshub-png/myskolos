import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { safeInternalRedirect } from './lib/safe-redirect';

const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME ?? 'school_session';

/**
 * Navigation aid only — not the security boundary.
 * NestJS authenticates every protected API request independently.
 */
export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  if (!pathname.startsWith('/app')) {
    return NextResponse.next();
  }

  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE)?.value);
  if (!hasSession) {
    const login = new URL('/login', req.url);
    const next = safeInternalRedirect(`${pathname}${req.nextUrl.search}`);
    login.searchParams.set('next', next);
    return NextResponse.redirect(login);
  }

  // Reject open redirects if somehow present on protected nav
  const nextParam = searchParams.get('next');
  if (nextParam && safeInternalRedirect(nextParam) !== nextParam) {
    const clean = req.nextUrl.clone();
    clean.searchParams.delete('next');
    return NextResponse.redirect(clean);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/app/:path*'],
};
