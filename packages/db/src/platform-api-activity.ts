import type { Pool } from 'pg';
import { boundedInt } from './bounded-int.js';

export type PlatformApiActivityTrends = {
  generatedAt: string;
  scopeNote: string;
  days: number;
  byDay: Array<{
    day: string;
    auditEvents: number;
    platformSessions: number;
    workerReceipts: number;
    webhookDeliveries: number;
  }>;
  byAuditPrefix: Array<{ prefix: string; count: number }>;
  byWorkerJobType: Array<{ jobType: string; count: number }>;
};

function mergeDayMaps(
  audit: Map<string, number>,
  sessions: Map<string, number>,
  workers: Map<string, number>,
  webhooks: Map<string, number>,
  days: number,
): PlatformApiActivityTrends['byDay'] {
  const out: PlatformApiActivityTrends['byDay'] = [];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    const day = d.toISOString().slice(0, 10);
    out.push({
      day,
      auditEvents: audit.get(day) ?? 0,
      platformSessions: sessions.get(day) ?? 0,
      workerReceipts: workers.get(day) ?? 0,
      webhookDeliveries: webhooks.get(day) ?? 0,
    });
  }
  return out;
}

function toDayMap(rows: Array<{ day?: unknown; c?: unknown }>): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    map.set(String(row.day), Number(row.c));
  }
  return map;
}

export async function getPlatformApiActivityTrends(
  pool: Pool,
  opts: { days?: number } = {},
): Promise<PlatformApiActivityTrends> {
  const days = boundedInt(opts.days, 7, 1, 30);

  const windowSql = `now() - ($1::int * interval '1 day')`;
  const [audit, sessions, workers, webhooks, prefixes, jobTypes] = await Promise.all([
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS c
       FROM audit_events WHERE created_at > ${windowSql} GROUP BY 1`,
      [days],
    ),
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS c
       FROM platform_sessions WHERE created_at > ${windowSql} GROUP BY 1`,
      [days],
    ),
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS c
       FROM worker_job_receipts WHERE created_at > ${windowSql} GROUP BY 1`,
      [days],
    ),
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS c
       FROM platform_webhook_deliveries WHERE created_at > ${windowSql} GROUP BY 1`,
      [days],
    ),
    pool.query(
      `SELECT split_part(action, '.', 1) AS prefix, COUNT(*)::int AS c
       FROM audit_events WHERE created_at > ${windowSql}
       GROUP BY 1 ORDER BY c DESC LIMIT 20`,
      [days],
    ),
    pool.query(
      `SELECT job_type, COUNT(*)::int AS c
       FROM worker_job_receipts WHERE created_at > ${windowSql}
       GROUP BY 1 ORDER BY c DESC LIMIT 20`,
      [days],
    ),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    scopeNote:
      'Control-plane counts from audit_events, platform_sessions, worker_job_receipts, and webhook deliveries. Not HTTP access logs, APM, or school-API traces.',
    days,
    byDay: mergeDayMaps(
      toDayMap(audit.rows),
      toDayMap(sessions.rows),
      toDayMap(workers.rows),
      toDayMap(webhooks.rows),
      days,
    ),
    byAuditPrefix: prefixes.rows.map((r) => ({
      prefix: String(r.prefix || '(none)'),
      count: Number(r.c),
    })),
    byWorkerJobType: jobTypes.rows.map((r) => ({
      jobType: String(r.job_type),
      count: Number(r.c),
    })),
  };
}
