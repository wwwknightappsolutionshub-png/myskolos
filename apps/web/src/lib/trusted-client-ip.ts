import { isIP } from 'node:net';

/** Same rules as packages/db client-ip (audit + rate limits). */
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
 * Prefer socket peer; honour X-Forwarded-For only when the peer is a trusted loopback proxy.
 * Never use the first XFF hop (client-spoofable when peer is not trusted).
 */
export function resolveTrustedClientIp(input: {
  remoteAddress?: string | null;
  forwardedFor?: string | null;
  trustLoopbackProxy: boolean;
}): string {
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
  if (peer) return peer;
  return 'unknown';
}