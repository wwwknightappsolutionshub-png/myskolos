import type { Pool } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

/** After this many 404 responses in the probe window, block the client IP. */
export const ROUTE_PROBE_MAX_ATTEMPTS = 5;
export const ROUTE_PROBE_WINDOW_MINUTES = 30;
export const IP_BLOCK_DURATION_HOURS = 12;

export type ClientIpBlockReason = 'route_probe' | 'auth_endpoint';

function assertValidIp(ip: string): string {
  const trimmed = ip.trim();
  if (!trimmed) return '0.0.0.0';
  return trimmed;
}

export async function assertClientIpNotBlocked(pool: Pool, clientIp: string): Promise<void> {
  const ip = assertValidIp(clientIp);
  const active = await pool.query<{ reason: string }>(
    `SELECT reason FROM client_ip_blocks
     WHERE client_ip = $1::inet AND blocked_until > now()
     ORDER BY blocked_until DESC
     LIMIT 1`,
    [ip],
  );
  if (active.rowCount && active.rows[0]) {
    throw new TenantAccessError(
      'CLIENT_IP_BLOCKED',
      'Access from this network is temporarily blocked — try again later',
    );
  }
}

export async function blockClientIp(
  pool: Pool,
  input: { clientIp: string; reason: ClientIpBlockReason; hours?: number },
): Promise<void> {
  const ip = assertValidIp(input.clientIp);
  const hours = input.hours ?? IP_BLOCK_DURATION_HOURS;
  await pool.query(
    `INSERT INTO client_ip_blocks (id, client_ip, reason, blocked_until)
     VALUES ($1, $2::inet, $3, now() + ($4 || ' hours')::interval)`,
    [newId(), ip, input.reason, String(hours)],
  );
}

export async function recordRouteProbe404(
  pool: Pool,
  input: { clientIp: string; requestPath: string },
): Promise<void> {
  const ip = assertValidIp(input.clientIp);
  const path = input.requestPath.slice(0, 500);
  await pool.query(
    `INSERT INTO client_ip_route_probe_attempts (id, client_ip, request_path)
     VALUES ($1, $2::inet, $3)`,
    [newId(), ip, path],
  );
  const counted = await pool.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM client_ip_route_probe_attempts
     WHERE client_ip = $1::inet
       AND created_at > now() - ($2 || ' minutes')::interval`,
    [ip, String(ROUTE_PROBE_WINDOW_MINUTES)],
  );
  if (Number(counted.rows[0]?.c ?? 0) >= ROUTE_PROBE_MAX_ATTEMPTS) {
    await blockClientIp(pool, { clientIp: ip, reason: 'route_probe' });
  }
}

export async function resetIpSecurityStateForTests(pool: Pool, clientIp: string): Promise<void> {
  const ip = assertValidIp(clientIp);
  await pool.query(`DELETE FROM client_ip_blocks WHERE client_ip = $1::inet`, [ip]);
  await pool.query(`DELETE FROM client_ip_route_probe_attempts WHERE client_ip = $1::inet`, [ip]);
}