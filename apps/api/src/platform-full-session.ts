import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import type { Pool } from 'pg';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';

/** Legacy header auth must never grant platform privilege. */
export function rejectLegacyPlatformHeader(req: Request): void {
  if (req.headers['x-platform-session']) {
    throw new ForbiddenException({ code: 'PLATFORM_HEADER_AUTH_DISABLED' });
  }
}

/** Full MFA-completed platform session only — blocks enrollment_required cookies. */
export async function requireFullPlatformSessionFromRequest(
  controlPool: Pool,
  req: Request,
  env: AppEnv,
): Promise<{ accountId: string; sessionId: string }> {
  rejectLegacyPlatformHeader(req);
  const token = req.cookies?.[env.PLATFORM_SESSION_COOKIE_NAME] as string | undefined;
  if (!token) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
  const session = await resolvePlatformSessionForRequest(controlPool, token, env);
  if (!session || session.authLevel !== 'full') {
    throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
  }
  return { accountId: session.accountId, sessionId: session.sessionId };
}