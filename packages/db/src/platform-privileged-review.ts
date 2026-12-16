import type { Pool } from 'pg';
import { boundedInt } from './bounded-int.js';
import { TenantAccessError } from './errors.js';
import { sanitizeAuditMeta } from './sensitive-text.js';

/** Control-plane actions that change access, grants, secrets-adjacent config, or lifecycle. */
export const PRIVILEGED_ACTION_LIKE = [
  'platform.account.%',
  'support_grant%',
  'platform.tenant.lifecycle%',
  'platform.config.%',
  'platform.entitlement.%',
  'platform.backup.%',
  'platform.restore%',
  'platform.data_lifecycle%',
  'platform.paystack%',
  'platform.email.settings%',
  'platform.messaging.credential%',
  'platform.operator.preferences%',
  'platform.incident.%',
] as const;

export type PrivilegedReviewEvent = {
  id: string;
  action: string;
  outcome: string;
  actorId: string | null;
  actorEmail: string | null;
  tenantId: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
};

export type PrivilegedSessionRow = {
  sessionId: string;
  accountId: string;
  email: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  active: boolean;
};

export type PlatformPrivilegedAccessReview = {
  generatedAt: string;
  scopeNote: string;
  totalEvents: number;
  offset: number;
  limit: number;
  events: PrivilegedReviewEvent[];
  sessions: PrivilegedSessionRow[];
};

function actionFilterSql(startIndex: number): { sql: string; params: string[] } {
  const params = [...PRIVILEGED_ACTION_LIKE];
  const sql = params.map((_, i) => `e.action LIKE $${startIndex + i}`).join(' OR ');
  return { sql: `(${sql})`, params };
}

export async function getPlatformPrivilegedAccessReview(
  pool: Pool,
  input: { actorId?: string; offset?: number; limit?: number } = {},
): Promise<PlatformPrivilegedAccessReview> {
  const limit = boundedInt(input.limit, 50, 1, 200);
  const offset = boundedInt(input.offset, 0, 0, 10_000);

  const where: string[] = [];
  const params: unknown[] = [];
  const likes = actionFilterSql(1);
  params.push(...likes.params);
  where.push(likes.sql);

  if (input.actorId?.trim()) {
    const id = input.actorId.trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      throw new TenantAccessError('PRIV_REVIEW_INVALID', 'actorId must be a UUID');
    }
    params.push(id);
    where.push(`e.actor_id = $${params.length}`);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const count = await pool.query(
    `SELECT COUNT(*)::int AS c FROM audit_events e ${whereSql}`,
    params,
  );
  const totalEvents = Number(count.rows[0]?.c ?? 0);

  const listParams = [...params, limit, offset];
  const events = await pool.query(
    `SELECT e.id, e.action, e.outcome, e.actor_id, e.tenant_id, e.meta, e.created_at,
            a.email_normalized AS actor_email
     FROM audit_events e
     LEFT JOIN platform_accounts a ON a.id = e.actor_id
     ${whereSql}
     ORDER BY e.created_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams,
  );

  const sessions = await pool.query(
    `SELECT s.id, s.account_id, a.email_normalized, s.created_at, s.expires_at, s.revoked_at
     FROM platform_sessions s
     JOIN platform_accounts a ON a.id = s.account_id
     ORDER BY s.created_at DESC
     LIMIT 40`,
  );

  return {
    generatedAt: new Date().toISOString(),
    scopeNote:
      'Platform-operator privileged actions and session rows only. Emails are control-plane administrators. No pupil or school-user directory. Role matrix stays read-only for Target A.',
    totalEvents,
    offset,
    limit,
    events: events.rows.map((row) => ({
      id: String(row.id),
      action: String(row.action),
      outcome: String(row.outcome),
      actorId: row.actor_id ? String(row.actor_id) : null,
      actorEmail: row.actor_email ? String(row.actor_email) : null,
      tenantId: row.tenant_id ? String(row.tenant_id) : null,
      meta: sanitizeAuditMeta(row.meta),
      createdAt: new Date(row.created_at as string | Date).toISOString(),
    })),
    sessions: sessions.rows.map((row) => {
      const revokedAt = row.revoked_at
        ? new Date(row.revoked_at as string | Date).toISOString()
        : null;
      const expiresAt = new Date(row.expires_at as string | Date).toISOString();
      const active = !revokedAt && new Date(expiresAt).getTime() > Date.now();
      return {
        sessionId: String(row.id),
        accountId: String(row.account_id),
        email: String(row.email_normalized),
        createdAt: new Date(row.created_at as string | Date).toISOString(),
        expiresAt,
        revokedAt,
        active,
      };
    }),
  };
}
