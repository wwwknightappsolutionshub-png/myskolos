import type { PoolClient } from 'pg';
import { accountHasRole } from './school-setup.js';
import { TenantAccessError } from './errors.js';
import { csvCell } from './csv-safe.js';

const REASONS = ['illness', 'medical_appointment', 'family_matter', 'transport', 'other'] as const;

function requireDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'date must be YYYY-MM-DD');
  }
  return value;
}

/** Admin-only EX-04 aggregates. No pupil-level rows; reasons never leave admin scope. */
export async function absenceReasonAnalytics(
  client: PoolClient,
  accountId: string,
  fromRaw: string,
  toRaw: string,
) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (!admin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required for absence-reason analytics');

  const from = requireDate(fromRaw);
  const to = requireDate(toRaw);
  if (from > to) throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'from must be on or before to');

  const totals = await client.query(
    `SELECT coalesce(r.absence_reason, 'unknown') AS reason,
            count(*)::int AS c
     FROM attendance_records r
     JOIN attendance_sessions s ON s.id = r.session_id
     WHERE s.session_date BETWEEN $1::date AND $2::date
       AND r.status IN ('absent', 'excused')
       AND r.absence_reason IS NOT NULL
     GROUP BY coalesce(r.absence_reason, 'unknown')
     ORDER BY c DESC`,
    [from, to],
  );

  const byWeek = await client.query(
    `SELECT date_trunc('week', s.session_date)::date AS week_start,
            coalesce(r.absence_reason, 'unknown') AS reason,
            count(*)::int AS c
     FROM attendance_records r
     JOIN attendance_sessions s ON s.id = r.session_id
     WHERE s.session_date BETWEEN $1::date AND $2::date
       AND r.status IN ('absent', 'excused')
       AND r.absence_reason IS NOT NULL
     GROUP BY week_start, coalesce(r.absence_reason, 'unknown')
     ORDER BY week_start ASC, c DESC`,
    [from, to],
  );

  const reasonMap = new Map<string, number>();
  for (const row of totals.rows) {
    reasonMap.set(String(row.reason), Number(row.c));
  }
  const byReason: Array<{ reason: string; count: number }> = REASONS.map((reason) => ({
    reason,
    count: reasonMap.get(reason) ?? 0,
  }));
  if (reasonMap.has('unknown')) {
    byReason.push({ reason: 'unknown', count: reasonMap.get('unknown') ?? 0 });
  }

  const weeks = new Map<string, Array<{ reason: string; count: number }>>();
  for (const row of byWeek.rows) {
    const key = String(row.week_start).slice(0, 10);
    const list = weeks.get(key) ?? [];
    list.push({ reason: String(row.reason), count: Number(row.c) });
    weeks.set(key, list);
  }

  const totalMarked = byReason.reduce((sum, row) => sum + row.count, 0);

  return {
    from,
    to,
    totalWithReason: totalMarked,
    byReason,
    trends: [...weeks.entries()].map(([weekStart, rows]) => ({ weekStart, rows })),
  };
}

/** Counts only. No pupil names. */
export function renderAbsenceReasonCsv(report: {
  from: string;
  to: string;
  byReason: Array<{ reason: string; count: number }>;
}): string {
  const lines = ['reason,count', ...report.byReason.map((row) => `${csvCell(row.reason)},${csvCell(row.count)}`)];
  lines.push(`${csvCell('range')},${csvCell(`${report.from}..${report.to}`)}`);
  return `${lines.join('\n')}\n`;
}