import type { AppEnv } from '@myskolos/contracts';
import type { Pool } from 'pg';
import { resolvePlatformSession } from '@myskolos/db';

/** Validates platform session and slides idle expiry on activity (production security pack). */
export async function resolvePlatformSessionForRequest(
  controlPool: Pool,
  token: string,
  env: AppEnv,
): Promise<
  Awaited<ReturnType<typeof resolvePlatformSession>>
> {
  return resolvePlatformSession(controlPool, token, {
    slideIdleMinutes: env.SESSION_IDLE_TIMEOUT_MINUTES,
  });
}