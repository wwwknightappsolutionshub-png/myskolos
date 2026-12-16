import type { Pool } from 'pg';
import { boundedInt } from './bounded-int.js';
import { csvCell } from './csv-safe.js';

export type PlatformSecurityTrendDay = {
  day: string;
  failedAuthAttempts: number;
  auditDenials: number;
  grantEvents: number;
  breakGlassEvents: number;
  incidentsOpened: number;
};

export type PlatformSecurityTrends = {
  generatedAt: string;
  scopeNote: string;
  days: number;
  totals: {
    failedAuthAttempts: number;
    auditDenials: number;
    grantEvents: number;
    breakGlassEvents: number;
    incidentsOpened: number;
    incidentsOpenNow: number;
  };
  byDay: PlatformSecurityTrendDay[];
  deniedByActionPrefix: Array<{ prefix: string; count: number }>;
};

function toDayMap(rows: Array<{ day?: unknown; c?: unknown }>): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    map.set(String(row.day), Number(row.c));
  }
  return map;
}

function fillDays(
  days: number,
  maps: {
    failed: Map<string, number>;
    denials: Map<string, number>;
    grants: Map<string, number>;
    glass: Map<string, number>;
    incidents: Map<string, number>;
  },
): PlatformSecurityTrendDay[] {
  const out: PlatformSecurityTrendDay[] = [];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    const day = d.toISOString().slice(0, 10);
    out.push({
      day,
      failedAuthAttempts: maps.failed.get(day) ?? 0,
      auditDenials: maps.denials.get(day) ?? 0,
      grantEvents: maps.grants.get(day) ?? 0,
      breakGlassEvents: maps.glass.get(day) ?? 0,
      incidentsOpened: maps.incidents.get(day) ?? 0,
    });
  }
  return out;
}

const DENIAL_OUTCOME = `(lower(outcome) LIKE '%fail%' OR lower(outcome) LIKE '%deny%' OR lower(outcome) LIKE '%denied%' OR lower(outcome) LIKE '%forbidden%')`;

/**
 * Control-plane security counts over a UTC day series.
 * Not a SIEM, APM, or school-login log.
 */
export async function getPlatformSecurityTrends(
  pool: Pool,
  opts: { days?: number } = {},
): Promise<PlatformSecurityTrends> {
  const days = boundedInt(opts.days, 7, 1, 30);
  const windowSql = `now() - ($1::int * interval '1 day')`;

  const [failed, denials, grants, glass, incidents, openNow, prefixes] = await Promise.all([
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS c
       FROM platform_auth_ip_attempts
       WHERE success = false AND created_at > ${windowSql}
       GROUP BY 1`,
      [days],
    ),
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS c
       FROM audit_events
       WHERE ${DENIAL_OUTCOME} AND created_at > ${windowSql}
       GROUP BY 1`,
      [days],
    ),
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS c
       FROM audit_events
       WHERE action LIKE 'support_grant%' AND created_at > ${windowSql}
       GROUP BY 1`,
      [days],
    ),
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS c
       FROM audit_events
       WHERE (action ILIKE '%break_glass%' OR action ILIKE '%break-glass%')
         AND created_at > ${windowSql}
       GROUP BY 1`,
      [days],
    ),
    pool.query(
      `SELECT to_char(opened_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS c
       FROM platform_incidents
       WHERE opened_at > ${windowSql}
       GROUP BY 1`,
      [days],
    ),
    pool.query(
      `SELECT COUNT(*)::int AS c FROM platform_incidents WHERE status <> 'closed'`,
    ),
    pool.query(
      `SELECT split_part(action, '.', 1) AS prefix, COUNT(*)::int AS c
       FROM audit_events
       WHERE ${DENIAL_OUTCOME} AND created_at > ${windowSql}
       GROUP BY 1
       ORDER BY c DESC
       LIMIT 20`,
      [days],
    ),
  ]);

  const byDay = fillDays(days, {
    failed: toDayMap(failed.rows),
    denials: toDayMap(denials.rows),
    grants: toDayMap(grants.rows),
    glass: toDayMap(glass.rows),
    incidents: toDayMap(incidents.rows),
  });

  const sum = (key: keyof PlatformSecurityTrendDay) =>
    byDay.reduce((n, row) => n + (typeof row[key] === 'number' ? row[key] : 0), 0);

  return {
    generatedAt: new Date().toISOString(),
    scopeNote:
      'UTC daily counts from platform_auth_ip_attempts, audit_events (denied outcomes / support grants / break-glass actions), and platform_incidents. Not a SIEM. School login denials stay in each school database.',
    days,
    totals: {
      failedAuthAttempts: sum('failedAuthAttempts'),
      auditDenials: sum('auditDenials'),
      grantEvents: sum('grantEvents'),
      breakGlassEvents: sum('breakGlassEvents'),
      incidentsOpened: sum('incidentsOpened'),
      incidentsOpenNow: Number(openNow.rows[0]?.c ?? 0),
    },
    byDay,
    deniedByActionPrefix: prefixes.rows.map((r) => ({
      prefix: String(r.prefix || '(none)'),
      count: Number(r.c),
    })),
  };
}

export function renderPlatformSecurityTrendsCsv(trends: PlatformSecurityTrends): string {
  const header = [
    'day',
    'failed_auth_attempts',
    'audit_denials',
    'grant_events',
    'break_glass_events',
    'incidents_opened',
  ];
  const lines = [header.join(',')];
  for (const d of trends.byDay) {
    lines.push(
      [
        csvCell(d.day),
        csvCell(d.failedAuthAttempts),
        csvCell(d.auditDenials),
        csvCell(d.grantEvents),
        csvCell(d.breakGlassEvents),
        csvCell(d.incidentsOpened),
      ].join(','),
    );
  }
  lines.push('');
  lines.push(`# generated_at,${csvCell(trends.generatedAt)}`);
  lines.push(
    `# totals_failed,${trends.totals.failedAuthAttempts},denials,${trends.totals.auditDenials},grants,${trends.totals.grantEvents},break_glass,${trends.totals.breakGlassEvents},incidents_opened,${trends.totals.incidentsOpened},open_now,${trends.totals.incidentsOpenNow}`,
  );
  return lines.join('\r\n');
}
