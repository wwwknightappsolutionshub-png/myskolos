import type { NextFunction, Request, Response } from 'express';
import type { AppEnv } from '@myskolos/contracts';

/**
 * Baseline API security headers for restricted staging / production-like hosts.
 * HSTS (force HTTPS in browsers) only when APP_PUBLIC_URL is https AND
 * HTTPS_TRUSTED_PROXY=1 — meaning TLS is terminated at a trusted reverse proxy.
 */
export function applySecurityHeaders(env: AppEnv) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    res.removeHeader('Server');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    if (env.HTTPS_TRUSTED_PROXY === '1' && env.APP_PUBLIC_URL.startsWith('https:')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}

/** Lab-only CORS exposure of password-reset test header — never in production. */
export function corsExposedHeaders(env: AppEnv, source: NodeJS.ProcessEnv = process.env): string[] {
  if (env.NODE_ENV === 'production') return [];
  if (String(source.TEST_EXPOSE_RESET_TOKENS ?? '').trim() === '1') {
    return ['X-Test-Reset-Token', 'X-Test-Magic-Link-Token'];
  }
  return [];
}

/** Safe listen address: loopback by default; public bind requires explicit override. */
export function resolveListenHost(env: AppEnv, source: NodeJS.ProcessEnv = process.env): string {
  const host = (env.API_LISTEN_HOST ?? '127.0.0.1').trim() || '127.0.0.1';
  const publicBind =
    host === '0.0.0.0' || host === '::' || host === '[::]' || host === '*';
  if (publicBind && String(source.ALLOW_PUBLIC_LISTEN ?? '').trim() !== '1') {
    throw new Error(
      'API_LISTEN_HOST public bind forbidden without ALLOW_PUBLIC_LISTEN=1 (prefer 127.0.0.1 behind HTTPS reverse proxy)',
    );
  }
  return host;
}
