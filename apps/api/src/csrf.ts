import { doubleCsrf } from 'csrf-csrf';
import type { Request, Response, NextFunction } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import { cookieSecureForEnv } from './cookie-flags.js';
import { isProvisioningCsrfExempt } from './provisioning-auth.js';

export type CsrfHelpers = {
  generateCsrfToken: (
    req: Request,
    res: Response,
    options?: { overwrite?: boolean; validateOnReuse?: boolean },
  ) => string;
  doubleCsrfProtection: (req: Request, res: Response, next: NextFunction) => void;
};

/**
 * Established double-submit CSRF (csrf-csrf). HttpOnly CSRF cookie + header token.
 * SameSite session cookie remains defence-in-depth, not the only control.
 */
export function createCsrfHelpers(env: AppEnv): CsrfHelpers {
  const secure = cookieSecureForEnv({
    nodeEnv: env.NODE_ENV,
    appPublicUrl: env.APP_PUBLIC_URL,
  });

  const { generateCsrfToken, doubleCsrfProtection } = doubleCsrf({
    getSecret: () => env.CSRF_SECRET,
    getSessionIdentifier: (req) => {
      const school = req.cookies?.[env.SESSION_COOKIE_NAME];
      if (typeof school === 'string' && school.length > 0) return `school:${school}`;
      const platform = req.cookies?.[env.PLATFORM_SESSION_COOKIE_NAME];
      if (typeof platform === 'string' && platform.length > 0) return `platform:${platform}`;
      const challenge = req.cookies?.[env.PLATFORM_MFA_CHALLENGE_COOKIE_NAME];
      if (typeof challenge === 'string' && challenge.length > 0) return `platform-mfa:${challenge}`;
      const schoolMfa = req.cookies?.[env.MFA_CHALLENGE_COOKIE_NAME];
      if (typeof schoolMfa === 'string' && schoolMfa.length > 0) return `school-mfa:${schoolMfa}`;
      return 'anonymous';
    },
    cookieName: env.CSRF_COOKIE_NAME,
    cookieOptions: {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure,
      // Host-only (no Domain) — school hosts must not share CSRF cookies across tenants.
    },
    getCsrfTokenFromRequest: (req) => {
      const header = req.headers['x-csrf-token'];
      if (typeof header === 'string') return header;
      if (Array.isArray(header) && header[0]) return header[0];
      return undefined;
    },
  });

  return { generateCsrfToken, doubleCsrfProtection };
}

export function isLoopbackUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
  } catch {
    return false;
  }
}

/** Paths that may skip CSRF (safe methods already skip; health is GET). */
export function csrfExemptPath(path: string): boolean {
  return (
    path === '/api/v1/health' ||
    path.startsWith('/api/v1/health/') ||
    path === '/api/v1/paystack/webhook' ||
    path === '/api/v1/bachs/webhook' ||
    path === '/api/v1/flutterwave/webhook' ||
    path === '/api/v1/stripe/webhook' ||
    path === '/api/v1/nomba/webhook' ||
    path === '/api/v1/internal/marketing/contact'
  );
}

export function csrfExemptRequest(req: Request): boolean {
  if (csrfExemptPath(req.path)) return true;
  return isProvisioningCsrfExempt(req);
}
