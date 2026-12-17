import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { accountHasRole } from './school-setup.js';

export interface SchoolAuditEvent {
  id: string;
  occurredAt: string;
  actorName: string | null;
  action: string;
  entityType: string;
  summary: string;
  clientIp: string | null;
}

export async function listSchoolAuditEvents(
  client: PoolClient,
  accountId: string,
  input: { limit?: number; offset?: number; actorAccountId?: string } = {},
): Promise<{ events: SchoolAuditEvent[]; limit: number; offset: number }> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (!admin) {
    throw new TenantAccessError('AUDIT_FORBIDDEN', 'school_admin required');
  }
  const requestedLimit = Number.isFinite(input.limit) ? Number(input.limit) : 50;
  const requestedOffset = Number.isFinite(input.offset) ? Number(input.offset) : 0;
  const limit = Math.min(Math.max(1, Math.floor(requestedLimit)), 50);
  const offset = Math.min(Math.max(0, Math.floor(requestedOffset)), 10_000);
  const params: unknown[] = [limit, offset];
  let actorSql = '';
  if (input.actorAccountId) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.actorAccountId)) {
      throw new TenantAccessError('INVALID', 'actorAccountId is invalid');
    }
    params.push(input.actorAccountId);
    actorSql = `WHERE e.actor_account_id = $3`;
  }
  const rows = await client.query(
    `SELECT e.id, e.occurred_at, e.action, e.entity_type, e.summary,
            host(e.client_ip) AS client_ip, a.display_name
     FROM school_audit_events e
     LEFT JOIN school_accounts a ON a.id = e.actor_account_id
     ${actorSql}
     ORDER BY e.occurred_at DESC, e.id DESC
     LIMIT $1 OFFSET $2`,
    params,
  );
  return {
    limit,
    offset,
    events: rows.rows.map((row) => ({
      id: String(row.id),
      occurredAt: new Date(row.occurred_at as string | Date).toISOString(),
      actorName: row.display_name ? String(row.display_name) : null,
      action: String(row.action),
      entityType: String(row.entity_type),
      summary: String(row.summary),
      clientIp: row.client_ip ? String(row.client_ip) : null,
    })),
  };
}

/** Stored role id and description. Fee payment recording roles are configured in Control Centre (`fee_payment_record_roles`). */
export async function listSchoolRoles(
  client: PoolClient,
  accountId: string,
): Promise<Array<{ id: string; description: string }>> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (!admin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  const rows = await client.query(`SELECT id, description FROM roles ORDER BY id`);
  return rows.rows.map((row) => ({ id: String(row.id), description: String(row.description) }));
}
