import type { Request } from 'express';
import { ForbiddenException } from '@nestjs/common';
import type { AppEnv } from '@myskolos/contracts';

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isUnsafeMethod(method: string): boolean {
  return UNSAFE.has(method.toUpperCase());
}

export function parseOriginAllowlist(env: AppEnv): string[] {
  const raw = env.WEB_ORIGIN_ALLOWLIST?.trim()
    ? env.WEB_ORIGIN_ALLOWLIST.split(',')
    : [env.APP_PUBLIC_URL];
  return raw
    .map((s) => s.trim())
    .filter(Boolean)
    .map((origin) => {
      const u = new URL(origin);
      return u.origin;
    });
}

/**
 * Strict Origin allowlist for unsafe methods. Referer used as fallback when Origin absent
 * (some same-origin navigations). Fail closed if neither matches.
 */
export function assertTrustedOrigin(req: Request, env: AppEnv): void {
  if (!isUnsafeMethod(req.method)) return;

  const allow = parseOriginAllowlist(env);
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (originHeader) {
    let origin: string;
    try {
      origin = new URL(originHeader).origin;
    } catch {
      throw new ForbiddenException({ code: 'ORIGIN_INVALID' });
    }
    if (!allow.includes(origin)) {
      throw new ForbiddenException({ code: 'ORIGIN_REJECTED' });
    }
    return;
  }

  const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
  if (referer) {
    let refOrigin: string;
    try {
      refOrigin = new URL(referer).origin;
    } catch {
      throw new ForbiddenException({ code: 'REFERER_INVALID' });
    }
    if (!allow.includes(refOrigin)) {
      throw new ForbiddenException({ code: 'REFERER_REJECTED' });
    }
    return;
  }

  // Non-browser / same-origin tooling may omit Origin+Referer (e.g. curl, Nest e2e).
  // Allow only when explicitly marked as trusted internal test client.
  if (req.headers['x-myskolos-internal'] === 'test' && env.NODE_ENV === 'test') {
    return;
  }

  throw new ForbiddenException({ code: 'ORIGIN_REQUIRED' });
}
