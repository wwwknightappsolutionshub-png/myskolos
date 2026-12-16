import type { Pool } from 'pg';
import { AUTH_IP_RATE_WINDOW_MINUTES } from './auth-endpoint-ip.js';

/** Failures in the rate window at or above this count are flagged (below lockout). */
export const SESSION_ANOMALY_FAILURE_THRESHOLD = 5;

export type PlatformAuthAttemptRow = {
  id: string;
  clientIp: string;
  endpoint: string;
  success: boolean;
  createdAt: string;
};

export type PlatformGrantAuditRow = {
  id: string;
  action: string;
  outcome: string;
  tenantId: string | null;
  actorId: string | null;
  createdAt: string;
};

export type PlatformSessionAnomaly = {
  clientIp: string;
  endpoint: string;
  failures: number;
  windowMinutes: number;
};

export type PlatformSecurityDenials = {
  generatedAt: string;
  scopeNote: string;
  fleet: {
    failedAttempts24h: number;
    grantEvents24h: number;
    anomalies: number;
  };
  failedAttempts: PlatformAuthAttemptRow[];
  grantEvents: PlatformGrantAuditRow[];
  auditDenials: PlatformGrantAuditRow[];
  anomalies: PlatformSessionAnomaly[];
};

export async function getPlatformSecurityDenials(
  pool: Pool,
  opts: { attemptLimit?: number; grantLimit?: number } = {},
): Promise<PlatformSecurityDenials> {
  const attemptLimit = Math.min(Math.max(opts.attemptLimit ?? 50, 1), 200);
  const grantLimit = Math.min(Math.max(opts.grantLimit ?? 50, 1), 200);

  const [failed24h, grants24h, attempts, grants, denials, anomalies] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS c FROM platform_auth_ip_attempts
       WHERE success = false AND created_at > now() - interval '24 hours'`,
    ),
    pool.query(
      `SELECT COUNT(*)::int AS c FROM audit_events
       WHERE action LIKE 'support_grant%' AND created_at > now() - interval '24 hours'`,
    ),
    pool.query(
      `SELECT id, host(client_ip) AS client_ip, endpoint, success, created_at
       FROM platform_auth_ip_attempts
       WHERE success = false
       ORDER BY created_at DESC
       LIMIT $1`,
      [attemptLimit],
    ),
    pool.query(
      `SELECT id, action, outcome, tenant_id, actor_id, created_at
       FROM audit_events
       WHERE action LIKE 'support_grant%'
       ORDER BY created_at DESC
       LIMIT $1`,
      [grantLimit],
    ),
    pool.query(
      `SELECT id, action, outcome, tenant_id, actor_id, created_at
       FROM audit_events
       WHERE (lower(outcome) LIKE '%fail%' OR lower(outcome) LIKE '%deny%' OR lower(outcome) LIKE '%denied%' OR lower(outcome) LIKE '%forbidden%')
       ORDER BY created_at DESC
       LIMIT $1`,
      [grantLimit],
    ),
    pool.query(
      `SELECT host(client_ip) AS client_ip, endpoint, COUNT(*)::int AS failures
       FROM platform_auth_ip_attempts
       WHERE success = false
         AND created_at > now() - ($1 || ' minutes')::interval
       GROUP BY client_ip, endpoint
       HAVING COUNT(*) >= $2
       ORDER BY failures DESC
       LIMIT 50`,
      [String(AUTH_IP_RATE_WINDOW_MINUTES), SESSION_ANOMALY_FAILURE_THRESHOLD],
    ),
  ]);

  const mapAttempt = (row: Record<string, unknown>): PlatformAuthAttemptRow => ({
    id: String(row.id),
    clientIp: String(row.client_ip),
    endpoint: String(row.endpoint),
    success: Boolean(row.success),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  });
  const mapAudit = (row: Record<string, unknown>): PlatformGrantAuditRow => ({
    id: String(row.id),
    action: String(row.action),
    outcome: String(row.outcome),
    tenantId: row.tenant_id ? String(row.tenant_id) : null,
    actorId: row.actor_id ? String(row.actor_id) : null,
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  });

  return {
    generatedAt: new Date().toISOString(),
    scopeNote:
      'Platform control-plane only: failed platform_auth_ip_attempts, support_grant* audit rows, and IPs with ≥5 failures in 15 minutes. Not a SIEM. School-login denials stay in each school database.',
    fleet: {
      failedAttempts24h: Number(failed24h.rows[0]?.c ?? 0),
      grantEvents24h: Number(grants24h.rows[0]?.c ?? 0),
      anomalies: anomalies.rowCount ?? 0,
    },
    failedAttempts: attempts.rows.map((r) => mapAttempt(r as Record<string, unknown>)),
    grantEvents: grants.rows.map((r) => mapAudit(r as Record<string, unknown>)),
    auditDenials: denials.rows.map((r) => mapAudit(r as Record<string, unknown>)),
    anomalies: anomalies.rows.map((r) => ({
      clientIp: String(r.client_ip),
      endpoint: String(r.endpoint),
      failures: Number(r.failures),
      windowMinutes: AUTH_IP_RATE_WINDOW_MINUTES,
    })),
  };
}
