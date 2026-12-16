import type { Pool } from 'pg';
import { boundedInt } from './bounded-int.js';
import { csvCell } from './csv-safe.js';

export type PlatformLifecycleSchoolRow = {
  id: string;
  slug: string;
  displayName: string;
  lifecycleState: string;
  primaryHost: string;
  createdAt: string;
  updatedAt: string;
};

export type PlatformLifecycleReport = {
  generatedAt: string;
  scopeNote: string;
  total: number;
  byState: Array<{ lifecycleState: string; count: number }>;
  schools: PlatformLifecycleSchoolRow[];
};

/**
 * Registry lifecycle summary for platform operators.
 * Hosts and states only — never db_name, db_role, secret_ref, or school-row data.
 */
export async function getPlatformLifecycleReport(
  pool: Pool,
  opts: { q?: string; limit?: number } = {},
): Promise<PlatformLifecycleReport> {
  const limit = boundedInt(opts.limit, 500, 1, 2000);
  const q = opts.q?.trim().toLowerCase();

  const byState = await pool.query(
    `SELECT lifecycle_state, COUNT(*)::int AS c
     FROM tenants
     GROUP BY lifecycle_state
     ORDER BY c DESC, lifecycle_state`,
  );

  const totalRow = await pool.query(`SELECT COUNT(*)::int AS c FROM tenants`);

  const params: unknown[] = [];
  const where: string[] = [];
  if (q) {
    params.push(`%${q}%`);
    where.push(
      `(lower(slug) LIKE $${params.length} OR lower(display_name) LIKE $${params.length} OR lower(primary_host) LIKE $${params.length})`,
    );
  }
  params.push(limit);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const schools = await pool.query(
    `SELECT id, slug, display_name, lifecycle_state, primary_host, created_at, updated_at
     FROM tenants
     ${whereSql}
     ORDER BY lifecycle_state, slug
     LIMIT $${params.length}`,
    params,
  );

  return {
    generatedAt: new Date().toISOString(),
    scopeNote:
      'Control-plane school registry only: slug, display name, lifecycle, primary host, timestamps. Not pupil/finance/staff rows and not database credentials.',
    total: Number(totalRow.rows[0]?.c ?? 0),
    byState: byState.rows.map((r) => ({
      lifecycleState: String(r.lifecycle_state),
      count: Number(r.c),
    })),
    schools: schools.rows.map((r) => ({
      id: String(r.id),
      slug: String(r.slug),
      displayName: String(r.display_name),
      lifecycleState: String(r.lifecycle_state),
      primaryHost: String(r.primary_host),
      createdAt: new Date(r.created_at as string | Date).toISOString(),
      updatedAt: new Date(r.updated_at as string | Date).toISOString(),
    })),
  };
}

export function renderPlatformLifecycleReportCsv(report: PlatformLifecycleReport): string {
  const header = [
    'slug',
    'display_name',
    'lifecycle_state',
    'primary_host',
    'created_at',
    'updated_at',
  ];
  const lines = [header.join(',')];
  for (const s of report.schools) {
    lines.push(
      [
        csvCell(s.slug),
        csvCell(s.displayName),
        csvCell(s.lifecycleState),
        csvCell(s.primaryHost),
        csvCell(s.createdAt),
        csvCell(s.updatedAt),
      ].join(','),
    );
  }
  lines.push('');
  lines.push(`# generated_at,${csvCell(report.generatedAt)}`);
  lines.push(`# registry_total,${report.total}`);
  for (const row of report.byState) {
    lines.push(`# state_${row.lifecycleState},${row.count}`);
  }
  return lines.join('\r\n');
}
