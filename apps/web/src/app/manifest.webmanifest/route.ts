import { NextResponse } from 'next/server';
import { HostUntrustedError, resolveTrustedBrowserHost } from '@/lib/trusted-browser-host';
import { buildPwaManifest } from '@/lib/pwa-manifest';

export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  const proto = new URL(req.url).protocol.replace(':', '') || 'http';
  let trusted;
  try {
    trusted = resolveTrustedBrowserHost(req.headers.get('host'), proto);
  } catch (err) {
    const code = err instanceof HostUntrustedError ? err.code : 'HOST_UNTRUSTED';
    return NextResponse.json({ code }, { status: 403 });
  }
  return NextResponse.json(buildPwaManifest(trusted.origin), {
    headers: {
      'content-type': 'application/manifest+json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
