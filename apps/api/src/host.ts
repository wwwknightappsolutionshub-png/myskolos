import type { Request } from 'express';
import { ForbiddenException } from '@nestjs/common';

/**
 * Resolve trusted host for tenant mapping.
 * Never treat X-Tenant-Id / client DB fields as authority.
 *
 * X-Forwarded-Host is only honoured when the TCP peer is a trusted loopback proxy
 * (Next.js same-origin BFF). Client-injected forwarded hosts fail closed.
 */
export function resolveRequestHost(
  req: Request,
  forwardedHost?: string,
  opts?: { trustedHostSuffix?: string; trustLoopbackProxy?: boolean },
): string {
  const suffix = (
    opts?.trustedHostSuffix ??
    process.env.TRUSTED_HOST_SUFFIX ??
    '.localhost'
  ).toLowerCase();
  const trustProxy = opts?.trustLoopbackProxy !== false;

  const headerHost = normalizeHost(
    typeof req.headers.host === 'string' ? req.headers.host : req.hostname || '',
  );
  const xfRaw =
    forwardedHost?.split(',')[0]?.trim() ||
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
      : '') ||
    '';
  const xfHost = xfRaw ? normalizeHost(xfRaw) : '';

  if (xfHost) {
    if (!trustProxy || !isLoopbackPeer(req)) {
      throw new ForbiddenException({ code: 'FORWARD_HOST_UNTRUSTED' });
    }
    assertHostPlausible(xfHost, suffix);
    // Ambiguous: browser Host already names a school host that disagrees with forward.
    if (headerHost && looksLikeTenantHost(headerHost, suffix) && headerHost !== xfHost) {
      throw new ForbiddenException({ code: 'HOST_MISMATCH' });
    }
    return xfHost;
  }

  if (!headerHost) throw new ForbiddenException({ code: 'HOST_REQUIRED' });
  assertHostPlausible(headerHost, suffix);
  return headerHost;
}

export function rejectClientDbSelectors(body: Record<string, unknown> | undefined): void {
  if (!body) return;
  if (body.databaseUrl || body.connectionString || body.dbName) {
    throw new ForbiddenException({ code: 'CLIENT_DB_FORBIDDEN' });
  }
}

export function normalizeHost(raw: string): string {
  return raw.toLowerCase().split(':')[0]?.trim() ?? '';
}

function looksLikeTenantHost(host: string, suffix: string): boolean {
  return host.endsWith(suffix) && host !== 'localhost' && !host.startsWith('127.');
}

function assertHostPlausible(host: string, suffix: string): void {
  if (!host) throw new ForbiddenException({ code: 'HOST_REQUIRED' });
  if (host.includes('/') || host.includes(' ') || host.includes('@') || host.includes('..')) {
    throw new ForbiddenException({ code: 'HOST_INVALID' });
  }
  const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const dnsOk = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(host);
  if (!ipv4 && !dnsOk) throw new ForbiddenException({ code: 'HOST_INVALID' });
  // Allow loopback API hosts for health/platform tooling without tenant context callers.
  if (host === 'localhost' || host === '127.0.0.1') return;
  if (suffix.startsWith('.') && host.endsWith(suffix) && host.length > suffix.length) return;
  // Unknown suffix — still return host for registry fail-closed (unknown tenant).
}

export function isLoopbackPeer(req: Request): boolean {
  const raw = req.socket?.remoteAddress || (req as Request & { ip?: string }).ip || '';
  const ip = raw.replace(/^::ffff:/, '');
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}
