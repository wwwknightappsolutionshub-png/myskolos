import type { Pool } from 'pg';
import { csvCell } from './csv-safe.js';
import { TenantAccessError } from './errors.js';
import type { AuditEventRow } from './platform-control-centre.js';
import { sanitizeAuditMeta } from './sensitive-text.js';

export type PlatformAdminAuditFilters = {
  actionPrefix?: string;
  tenantId?: string;
  actorId?: string;
  outcome?: string;
  from?: string;
  to?: string;
  offset?: number;
  limit?: number;
};

export type PlatformAdminAuditEvent = AuditEventRow & {
  actorType: string;
  correlationId: string | null;
};

export type PlatformAdminAuditHistory = {
  generatedAt: string;
  total: number;
  offset: number;
  limit: number;
  events: PlatformAdminAuditEvent[];
};

function parseOptionalInstant(value: string | undefined, field: 'from' | 'to'): Date | null {
  if (!value?.trim()) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new TenantAccessError('AUDIT_RANGE_INVALID', `Invalid ${field} timestamp`);
  }
  return d;
}

function uuidOrUndefined(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  const v = value.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)) {
    return undefined;
  }
  return v;
}

export async function queryPlatformAdminAuditHistory(
  pool: Pool,
  input: PlatformAdminAuditFilters = {},
): Promise<PlatformAdminAuditHistory> {
  const limit = Math.min(Math.max(1, input.limit ?? 50), 200);
  const offset = Math.min(Math.max(0, input.offset ?? 0), 10_000);
  const params: unknown[] = [];
  const where: string[] = [];

  const prefix = input.actionPrefix?.trim();
  if (prefix) {
    params.push(`${prefix}%`);
    where.push(`action LIKE $${params.length}`);
  }
  const tenantId = uuidOrUndefined(input.tenantId);
  if (tenantId) {
    params.push(tenantId);
    where.push(`tenant_id = $${params.length}`);
  }
  const actorId = uuidOrUndefined(input.actorId);
  if (actorId) {
    params.push(actorId);
    where.push(`actor_id = $${params.length}`);
  }
  const outcome = input.outcome?.trim();
  if (outcome) {
    params.push(outcome);
    where.push(`outcome = $${params.length}`);
  }
  const from = parseOptionalInstant(input.from, 'from');
  if (from) {
    params.push(from.toISOString());
    where.push(`created_at >= $${params.length}::timestamptz`);
  }
  const to = parseOptionalInstant(input.to, 'to');
  if (to) {
    params.push(to.toISOString());
    where.push(`created_at <= $${params.length}::timestamptz`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await pool.query(
    `SELECT COUNT(*)::int AS c FROM audit_events ${whereSql}`,
    params,
  );
  const total = Number(count.rows[0]?.c ?? 0);

  const listParams = [...params, limit, offset];
  const result = await pool.query(
    `SELECT id, actor_type, actor_id, tenant_id, action, outcome, correlation_id, meta, created_at
     FROM audit_events
     ${whereSql}
     ORDER BY created_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams,
  );

  return {
    generatedAt: new Date().toISOString(),
    total,
    offset,
    limit,
    events: result.rows.map((row) => ({
      id: String(row.id),
      actorType: String(row.actor_type),
      actorId: row.actor_id ? String(row.actor_id) : null,
      tenantId: row.tenant_id ? String(row.tenant_id) : null,
      action: String(row.action),
      outcome: String(row.outcome),
      correlationId: row.correlation_id ? String(row.correlation_id) : null,
      meta: sanitizeAuditMeta(row.meta),
      createdAt: new Date(row.created_at as string | Date).toISOString(),
    })),
  };
}

export function renderPlatformAdminAuditCsv(history: PlatformAdminAuditHistory): string {
  const header = ['created_at', 'action', 'outcome', 'actor_type', 'actor_id', 'tenant_id'];
  const lines = [header.join(',')];
  for (const e of history.events) {
    lines.push(
      [
        e.createdAt,
        e.action,
        e.outcome,
        e.actorType,
        e.actorId ?? '',
        e.tenantId ?? '',
      ]
        .map((cell) => csvCell(cell))
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
