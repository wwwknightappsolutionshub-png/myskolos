import type { Pool } from 'pg';
import { boundedInt } from './bounded-int.js';
import { csvCell } from './csv-safe.js';
import { looksLikeCredential, sanitizeAuditMeta } from './sensitive-text.js';

export const CONFIG_HISTORY_ACTION_LIKE = [
  'platform.config.%',
  'platform.email.settings.%',
  'platform.feature_flag.%',
  'platform.messaging.credential.%',
] as const;

export type PlatformConfigHistoryEvent = {
  id: string;
  action: string;
  outcome: string;
  actorId: string | null;
  actorEmail: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
};

export type PlatformConfigChangeHistory = {
  generatedAt: string;
  scopeNote: string;
  total: number;
  offset: number;
  limit: number;
  currentEntries: Array<{
    key: string;
    valuePublic: string;
    description: string;
    updatedBy: string | null;
    updatedAt: string;
  }>;
  events: PlatformConfigHistoryEvent[];
};

export async function getPlatformConfigChangeHistory(
  pool: Pool,
  input: { actorId?: string; key?: string; offset?: number; limit?: number } = {},
): Promise<PlatformConfigChangeHistory> {
  const limit = boundedInt(input.limit, 50, 1, 200);
  const offset = boundedInt(input.offset, 0, 0, 10_000);

  const params: unknown[] = [];
  const likes = CONFIG_HISTORY_ACTION_LIKE.map((p, i) => {
    params.push(p);
    return `e.action LIKE $${i + 1}`;
  });
  const where: string[] = [`(${likes.join(' OR ')})`];

  if (input.actorId?.trim()) {
    params.push(input.actorId.trim());
    where.push(`e.actor_id = $${params.length}`);
  }
  if (input.key?.trim()) {
    params.push(input.key.trim().toLowerCase());
    where.push(`e.meta->>'key' = $${params.length}`);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const count = await pool.query(
    `SELECT COUNT(*)::int AS c FROM audit_events e ${whereSql}`,
    params,
  );

  const listParams = [...params, limit, offset];
  const events = await pool.query(
    `SELECT e.id, e.action, e.outcome, e.actor_id, e.meta, e.created_at, a.email_normalized AS actor_email
     FROM audit_events e
     LEFT JOIN platform_accounts a ON a.id = e.actor_id
     ${whereSql}
     ORDER BY e.created_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams,
  );

  const current = await pool.query(
    `SELECT key, value_public, description, updated_by_platform_account_id, updated_at
     FROM platform_config_entries ORDER BY key`,
  );

  return {
    generatedAt: new Date().toISOString(),
    scopeNote:
      'Public configuration registry history plus email/flag/messaging credential *events* (presence only). Secret values are never stored in this registry and are redacted if they appear in meta.',
    total: Number(count.rows[0]?.c ?? 0),
    offset,
    limit,
    currentEntries: current.rows.map((r) => ({
      key: String(r.key),
      valuePublic: looksLikeCredential(String(r.value_public)) ? '[redacted]' : String(r.value_public),
      description: String(r.description ?? ''),
      updatedBy: r.updated_by_platform_account_id
        ? String(r.updated_by_platform_account_id)
        : null,
      updatedAt: new Date(r.updated_at as string | Date).toISOString(),
    })),
    events: events.rows.map((row) => ({
      id: String(row.id),
      action: String(row.action),
      outcome: String(row.outcome),
      actorId: row.actor_id ? String(row.actor_id) : null,
      actorEmail: row.actor_email ? String(row.actor_email) : null,
      meta: sanitizeAuditMeta(row.meta, { keepConfigKey: true }),
      createdAt: new Date(row.created_at as string | Date).toISOString(),
    })),
  };
}

export function renderPlatformConfigHistoryCsv(history: PlatformConfigChangeHistory): string {
  const header = ['created_at', 'action', 'outcome', 'actor_email', 'config_key'];
  const lines = [header.join(',')];
  for (const e of history.events) {
    const key = typeof e.meta.key === 'string' ? e.meta.key : '';
    lines.push(
      [e.createdAt, e.action, e.outcome, e.actorEmail ?? '', key].map((cell) => csvCell(cell)).join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
