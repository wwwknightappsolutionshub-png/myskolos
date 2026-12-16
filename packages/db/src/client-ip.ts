import { isIP } from 'node:net';

/** Keep a real IPv4 or IPv6 address. Anything else becomes null. */
export function normalizeClientIp(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let value = raw.trim();
  if (!value) return null;
  if (value.startsWith('[') && value.includes(']')) {
    value = value.slice(1, value.indexOf(']'));
  }
  const zone = value.indexOf('%');
  if (zone >= 0) value = value.slice(0, zone);
  if (value.toLowerCase().startsWith('::ffff:')) {
    const mapped = value.slice(7);
    if (isIP(mapped) === 4) value = mapped;
  }
  if (isIP(value) === 0) return null;
  return value;
}

/**
 * Address to store on an audit row.
 * The socket peer is the default. X-Forwarded-For is read only when the peer is
 * the loopback reverse proxy and the deployment says that proxy is trusted.
 * The last address in the header is the hop that proxy added. A client-supplied
 * address earlier in the list is ignored.
 */
export function resolveAuditClientIp(input: {
  remoteAddress?: string | null;
  forwardedFor?: string | null;
  trustLoopbackProxy: boolean;
}): string | null {
  const peer = normalizeClientIp(input.remoteAddress);
  const loopback = peer === '127.0.0.1' || peer === '::1';
  if (input.trustLoopbackProxy && loopback && input.forwardedFor) {
    const parts = input.forwardedFor
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const hop = normalizeClientIp(parts[i]);
      if (hop) return hop;
    }
  }
  return peer;
}
