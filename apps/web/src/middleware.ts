import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SCHOOL_WELCOME_PATH } from './lib/auth-surface';
import {
  shouldDenyAutomatedAuthPost,
  shouldDenyAutomatedHtmlAccess,
  shouldDenyRetiredAuthApi,
} from './lib/crawler-policy';
import { isLegacyAuthPath } from './lib/legacy-auth-paths';
import { safeInternalRedirect } from './lib/safe-redirect';

const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME ?? 'school_session';

/**
 * Navigation aid only — not the security boundary.
 * NestJS authenticates every protected API request independently.
 */
export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const segment = pathname.split('/').find(Boolean) ?? '';
  if (segment.startsWith('.') || pathname.includes('/.') || /\/\.env/i.test(pathname)) {
    return new NextResponse(null, { status: 404 });
  }

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return new NextResponse(null, { status: 404 });
  }

  if (isLegacyAuthPath(pathname)) {
    return NextResponse.rewrite(new URL('/auth-removed', req.url));
  }

  if (shouldDenyRetiredAuthApi(req)) {
    return new NextResponse(null, {
      status: 404,
      headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' },
    });
  }

  if (shouldDenyAutomatedAuthPost(req)) {
    return new NextResponse('Forbidden', {
      status: 403,
      headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' },
    });
  }

  if (shouldDenyAutomatedHtmlAccess(req)) {
    return new NextResponse('Forbidden', {
      status: 403,
      headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' },
    });
  }

  if (!pathname.startsWith('/app')) {
    return NextResponse.next();
  }

  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE)?.value);
  if (!hasSession) {
    const welcome = new URL(SCHOOL_WELCOME_PATH, req.url);
    const next = safeInternalRedirect(`${pathname}${req.nextUrl.search}`);
    welcome.searchParams.set('next', next);
    return NextResponse.redirect(welcome);
  }

  const nextParam = searchParams.get('next');
  if (nextParam && safeInternalRedirect(nextParam) !== nextParam) {
    const clean = req.nextUrl.clone();
    clean.searchParams.delete('next');
    return NextResponse.redirect(clean);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};