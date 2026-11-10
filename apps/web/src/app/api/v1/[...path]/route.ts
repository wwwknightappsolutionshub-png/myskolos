import { NextRequest, NextResponse } from 'next/server';
import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import {
  HostUntrustedError,
  resolveTrustedBrowserHost,
} from '../../../../lib/trusted-browser-host';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
  // Never forward client-supplied forwarding headers — we set them ourselves.
  'x-forwarded-host',
  'x-forwarded-for',
  'x-forwarded-proto',
]);

function upstreamBase(): string {
  return (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000').replace(/\/$/, '');
}

type UpstreamResult = {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
};

/**
 * Same-origin BFF proxy using Node http(s) so Cookie / Set-Cookie round-trip
 * reliably (undici/fetch header quirks must not drop school-local cookies).
 * Tenant host comes ONLY from the browser request Host (nextUrl.host),
 * never from a client-injected X-Forwarded-Host.
 */
async function proxy(req: NextRequest, pathParts: string[]): Promise<NextResponse> {
  const targetPath = `/api/v1/${pathParts.join('/')}`;
  const url = new URL(targetPath + req.nextUrl.search, upstreamBase());
  const browserProto = req.nextUrl.protocol.replace(':', '') || 'http';
  let trusted;
  try {
    trusted = resolveTrustedBrowserHost(req.headers.get('host') || req.nextUrl.host, browserProto);
  } catch (err) {
    const code = err instanceof HostUntrustedError ? err.code : 'HOST_UNTRUSTED';
    return NextResponse.json({ code }, { status: 403 });
  }
  const browserHost = trusted.host;
  const browserOrigin = trusted.origin;

  // Lowercase header names so Origin/Cookie are not duplicated under mixed case
  // (Node http would otherwise send both and Express may read the wrong one).
  const outHeaderMap: Record<string, string> = {};
  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower)) return;
    outHeaderMap[lower] = value;
  });
  outHeaderMap['x-forwarded-host'] = browserHost;
  outHeaderMap['x-forwarded-proto'] = browserProto;
  // Authoritative browser origin for CSRF allowlist (overwrite any client Origin).
  outHeaderMap.origin = browserOrigin;

  const method = req.method.toUpperCase();
  let body: Buffer | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    body = Buffer.from(await req.arrayBuffer());
    outHeaderMap['content-length'] = String(body.length);
  }

  const upstream = await nodeUpstream(url, method, outHeaderMap, body);
  const responseHeaders = new Headers();
  for (const [key, value] of Object.entries(upstream.headers)) {
    if (!value) continue;
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || lower === 'set-cookie') continue;
    if (Array.isArray(value)) {
      responseHeaders.set(key, value.join(', '));
    } else {
      responseHeaders.set(key, value);
    }
  }

  // Fetch/NextResponse reject a body with 204/205/304.
  const status = upstream.status;
  const emptyStatus = status === 204 || status === 205 || status === 304;
  const response = new NextResponse(emptyStatus ? null : new Uint8Array(upstream.body), {
    status,
    headers: responseHeaders,
  });

  for (const raw of normalizeSetCookie(upstream.headers['set-cookie'])) {
    const scrubbed = raw.replace(/;\s*Domain=[^;]*/gi, '');
    response.headers.append('set-cookie', scrubbed);
  }

  return response;
}

function normalizeSetCookie(value: string | string[] | undefined): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value]).filter(
    (c) => typeof c === 'string' && c.length > 0,
  );
}

function nodeUpstream(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body?: Buffer,
): Promise<UpstreamResult> {
  const lib = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers: {
          ...headers,
          host: url.host,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 502,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    request.on('error', reject);
    if (body && body.length > 0) request.write(body);
    request.end();
  });
}

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
export async function POST(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
export async function PUT(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
export async function OPTIONS(req: NextRequest, ctx: Ctx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
