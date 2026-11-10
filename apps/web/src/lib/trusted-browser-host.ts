export class HostUntrustedError extends Error {
  readonly code = 'HOST_UNTRUSTED';
  constructor(message = 'Untrusted Host') {
    super(message);
    this.name = 'HostUntrustedError';
  }
}

function parseAllowlist(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((origin) => {
      try {
        return new URL(origin).origin;
      } catch {
        return '';
      }
    })
    .filter(Boolean);
}

/**
 * Validate the inbound browser Host before deriving Origin or X-Forwarded-Host.
 * Loopback, configured TRUSTED_HOST_SUFFIX, or WEB_ORIGIN_ALLOWLIST origins only.
 * No unrestricted wildcard.
 */
export function resolveTrustedBrowserHost(
  hostHeader: string | null | undefined,
  proto: string,
  env: Record<string, string | undefined> = process.env,
): { host: string; hostname: string; origin: string } {
  const raw = (hostHeader ?? '').trim().toLowerCase();
  if (!raw) throw new HostUntrustedError('HOST_REQUIRED');
  const hostname = raw.split(':')[0] ?? '';
  if (!hostname) throw new HostUntrustedError('HOST_REQUIRED');
  if (
    hostname.includes('..') ||
    hostname.includes('/') ||
    hostname.includes('@') ||
    hostname.includes(' ')
  ) {
    throw new HostUntrustedError('HOST_INVALID');
  }
  const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
  const dnsOk = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(hostname);
  if (!ipv4 && !dnsOk) throw new HostUntrustedError('HOST_INVALID');

  const loopback = hostname === 'localhost' || hostname === '127.0.0.1';
  const suffix = (env.TRUSTED_HOST_SUFFIX ?? '.localhost').toLowerCase();
  const suffixOk =
    suffix.startsWith('.') &&
    hostname.endsWith(suffix) &&
    hostname.length > suffix.length &&
    hostname !== suffix.slice(1);

  const safeProto = proto === 'https' ? 'https' : 'http';
  const origin = `${safeProto}://${raw}`;
  const allow = parseAllowlist(env.WEB_ORIGIN_ALLOWLIST);
  const allowOk = allow.includes(origin);

  if (!loopback && !suffixOk && !allowOk) {
    throw new HostUntrustedError('HOST_UNTRUSTED');
  }
  return { host: raw, hostname, origin };
}
