import { NextResponse } from 'next/server';
import { HostUntrustedError, resolveTrustedBrowserHost } from '@/lib/trusted-browser-host';
import { serviceWorkerScript } from '@/lib/pwa-sw-source';

export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  const proto = new URL(req.url).protocol.replace(':', '') || 'http';
  try {
    resolveTrustedBrowserHost(req.headers.get('host'), proto);
  } catch (err) {
    const code = err instanceof HostUntrustedError ? err.code : 'HOST_UNTRUSTED';
    return NextResponse.json({ code }, { status: 403 });
  }
  return new NextResponse(serviceWorkerScript(), {
    headers: {
      'content-type': 'application/javascript; charset=utf-8',
      'cache-control': 'no-cache',
      'service-worker-allowed': '/',
    },
  });
}
