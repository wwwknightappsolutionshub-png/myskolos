import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { blockClientIp, assertClientIpNotBlocked } from './ip-access-block.js';
import { newId } from './migrate.js';

export const AUTH_IP_RATE_WINDOW_MINUTES = 15;
export const AUTH_IP_MAX_FAILURES_DEFAULT = 10;
/** Login, reset confirm, magic consume — owner policy. */
export const AUTH_IP_MAX_FAILURES_SENSITIVE = 5;

export type AuthEndpointKey =
  | 'login'
  | 'session'
  | 'password_reset_request'
  | 'password_reset_confirm'
  | 'magic_link_request'
  | 'magic_link_consume';

/** Credential routes renamed to `/session` — telemetry stays on the `login` bucket. */
function normalizeAuthEndpoint(endpoint: AuthEndpointKey): AuthEndpointKey {
  return endpoint === 'session' ? 'login' : endpoint;
}

function maxFailures(endpoint: AuthEndpointKey): number {
  const key = normalizeAuthEndpoint(endpoint);
  return key === 'login' || key === 'password_reset_confirm' || key === 'magic_link_consume'
    ? AUTH_IP_MAX_FAILURES_SENSITIVE
    : AUTH_IP_MAX_FAILURES_DEFAULT;
}

function assertValidIp(ip: string): string {
  const trimmed = ip.trim();
  if (!trimmed) return '0.0.0.0';
  return trimmed;
}

export async function recordSchoolAuthIpAttempt(
  client: PoolClient,
  input: { clientIp: string; endpoint: AuthEndpointKey; success: boolean },
): Promise<void> {
  const endpoint = normalizeAuthEndpoint(input.endpoint);
  await client.query(
    `INSERT INTO auth_endpoint_ip_attempts (id, client_ip, endpoint, success)
     VALUES ($1, $2::inet, $3, $4)`,
    [newId(), assertValidIp(input.clientIp), endpoint, input.success],
  );
}

export async function assertSchoolAuthIpAllowed(
  client: PoolClient,
  controlPool: Pool,
  input: { clientIp: string; endpoint: AuthEndpointKey },
): Promise<void> {
  const ip = assertValidIp(input.clientIp);
  await assertClientIpNotBlocked(controlPool, ip);
  const endpoint = normalizeAuthEndpoint(input.endpoint);
  const limit = maxFailures(endpoint);
  const result = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM auth_endpoint_ip_attempts
     WHERE client_ip = $1::inet AND endpoint = $2 AND success = false
       AND created_at > now() - ($3 || ' minutes')::interval`,
    [ip, endpoint, String(AUTH_IP_RATE_WINDOW_MINUTES)],
  );
  if (Number(result.rows[0]?.c ?? 0) >= limit) {
    await blockClientIp(controlPool, { clientIp: ip, reason: 'auth_endpoint' });
    throw new TenantAccessError(
      'AUTH_RATE_LIMITED',
      'Too many attempts from this network — try again later',
    );
  }
}

export async function recordPlatformAuthIpAttempt(
  pool: Pool,
  input: { clientIp: string; endpoint: string; success: boolean },
): Promise<void> {
  await pool.query(
    `INSERT INTO platform_auth_ip_attempts (id, client_ip, endpoint, success)
     VALUES ($1, $2::inet, $3, $4)`,
    [newId(), assertValidIp(input.clientIp), input.endpoint, input.success],
  );
}

export async function assertPlatformAuthIpAllowed(
  pool: Pool,
  input: { clientIp: string; endpoint: string },
): Promise<void> {
  const ip = assertValidIp(input.clientIp);
  await assertClientIpNotBlocked(pool, ip);
  const result = await pool.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM platform_auth_ip_attempts
     WHERE client_ip = $1::inet AND endpoint = $2 AND success = false
       AND created_at > now() - ($3 || ' minutes')::interval`,
    [ip, input.endpoint, String(AUTH_IP_RATE_WINDOW_MINUTES)],
  );
  if (Number(result.rows[0]?.c ?? 0) >= AUTH_IP_MAX_FAILURES_SENSITIVE) {
    await blockClientIp(pool, { clientIp: ip, reason: 'auth_endpoint' });
    throw new TenantAccessError(
      'AUTH_RATE_LIMITED',
      'Too many attempts from this network — try again later',
    );
  }
}