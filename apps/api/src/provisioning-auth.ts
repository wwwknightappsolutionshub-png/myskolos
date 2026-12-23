import { ForbiddenException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { AppEnv } from '@myskolos/contracts';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';
import type { Pool } from 'pg';
import type { Request } from 'express';

export const PROVISIONING_KEY_HEADER = 'x-myskolos-provisioning-key';

const ONBOARDING_API_PREFIX = '/api/v1/onboarding';

export function resolveTenantProvisioningSecret(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const raw = env.TENANT_PROVISIONING_SECRET?.trim();
  if (!raw || raw.length < 32) return null;
  return raw;
}

export function provisioningKeyMatches(req: Request, secret: string): boolean {
  const header = req.headers[PROVISIONING_KEY_HEADER];
  const raw = typeof header === 'string' ? header : Array.isArray(header) ? header[0] : '';
  if (!raw) return false;
  const a = Buffer.from(raw);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isOnboardingPath(path: string): boolean {
  return path === ONBOARDING_API_PREFIX || path.startsWith(`${ONBOARDING_API_PREFIX}/`);
}

/** Server-to-server provisioning key on onboarding unsafe methods skips browser CSRF. */
export function isProvisioningCsrfExempt(req: Request): boolean {
  if (!isUnsafeOnboardingWrite(req)) return false;
  const secret = resolveTenantProvisioningSecret();
  if (!secret) return false;
  return provisioningKeyMatches(req, secret);
}

function isUnsafeOnboardingWrite(req: Request): boolean {
  const method = req.method?.toUpperCase() ?? 'GET';
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  return isOnboardingPath(req.path ?? '');
}

export async function assertProvisioningAuthorized(
  req: Request,
  env: AppEnv,
  controlPool: Pool,
): Promise<void> {
  if (env.NODE_ENV === 'production' && process.env.ALLOW_PROD_PROVISIONING !== '1') {
    throw new ForbiddenException({
      code: 'PROVISIONING_DISABLED',
      message: 'Production provisioning requires explicit operational enablement',
    });
  }

  const cookieName = env.PLATFORM_SESSION_COOKIE_NAME;
  const token = req.cookies?.[cookieName];
  if (typeof token === 'string' && token.length > 0) {
    const session = await resolvePlatformSessionForRequest(controlPool, token, env);
    if (session?.authLevel === 'full') return;
  }

  const secret = resolveTenantProvisioningSecret();
  if (secret && provisioningKeyMatches(req, secret)) return;

  throw new ForbiddenException({
    code: 'PROVISIONING_AUTH_REQUIRED',
    message: 'Platform operator session or provisioning key required',
  });
}