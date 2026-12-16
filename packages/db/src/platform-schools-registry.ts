import type { Pool } from 'pg';
import { TENANT_USAGE_ROLLUP_VERSION, type FleetUsageTotals } from './tenant-usage-rollups.js';

export type PlatformSchoolRegistryRow = {
  id: string;
  slug: string;
  displayName: string;
  lifecycleState: string;
  primaryHost: string;
  createdAt: string;
  usage: {
    studentsCount: number;
    teachersCount: number;
    guardiansCount: number;
    staffCount: number;
    schoolAccountsActive: number;
    lastRefreshedAt: string | null;
    lastJobStatus: string;
    lastErrorCode: string;
  };
};

function mapRow(r: Record<string, unknown>): PlatformSchoolRegistryRow {
  return {
    id: String(r.id),
    slug: String(r.slug),
    displayName: String(r.display_name),
    lifecycleState: String(r.lifecycle_state),
    primaryHost: String(r.primary_host),
    createdAt: new Date(r.created_at as string | Date).toISOString(),
    usage: {
      studentsCount: Number(r.students_count ?? 0),
      teachersCount: Number(r.teachers_count ?? 0),
      guardiansCount: Number(r.guardians_count ?? 0),
      staffCount: Number(r.staff_count ?? 0),
      schoolAccountsActive: Number(r.school_accounts_active ?? 0),
      lastRefreshedAt: r.last_refreshed_at ? String(r.last_refreshed_at) : null,
      lastJobStatus: String(r.last_job_status ?? 'pending'),
      lastErrorCode: String(r.last_error_code ?? ''),
    },
  };
}

async function fleetTotals(controlPool: Pool): Promise<FleetUsageTotals> {
  const fleetRes = await controlPool.query<{
    active_tenants: string;
    tenants_with_rollups: string;
    students: string;
    teachers: string;
    guardians: string;
    staff: string;
    accounts: string;
  }>(`
    SELECT
      (SELECT COUNT(*)::bigint FROM tenants WHERE lifecycle_state = 'ACTIVE') AS active_tenants,
      (SELECT COUNT(*)::bigint FROM tenant_usage_rollups WHERE last_job_status = 'success') AS tenants_with_rollups,
      COALESCE((SELECT SUM(students_count)::bigint FROM tenant_usage_rollups), 0) AS students,
      COALESCE((SELECT SUM(teachers_count)::bigint FROM tenant_usage_rollups), 0) AS teachers,
      COALESCE((SELECT SUM(guardians_count)::bigint FROM tenant_usage_rollups), 0) AS guardians,
      COALESCE((SELECT SUM(staff_count)::bigint FROM tenant_usage_rollups), 0) AS staff,
      COALESCE((SELECT SUM(school_accounts_active)::bigint FROM tenant_usage_rollups), 0) AS accounts
  `);
  const f = fleetRes.rows[0]!;
  return {
    activeTenants: Number(f.active_tenants),
    tenantsWithRollups: Number(f.tenants_with_rollups),
    studentsCount: Number(f.students),
    teachersCount: Number(f.teachers),
    guardiansCount: Number(f.guardians),
    staffCount: Number(f.staff),
    schoolAccountsActive: Number(f.accounts),
  };
}

/** Schools directory with ADR-017 B4 usage snapshots (no pupil rows). */
export async function listPlatformSchoolsRegistry(
  controlPool: Pool,
  opts: { q?: string; limit?: number } = {},
): Promise<{ schools: PlatformSchoolRegistryRow[]; fleet: FleetUsageTotals }> {
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 500);
  const q = opts.q?.trim().toLowerCase();
  const params: unknown[] = [];
  let where = '';
  if (q) {
    params.push(`%${q}%`);
    where = `WHERE (lower(t.slug) LIKE $1 OR lower(t.display_name) LIKE $1 OR lower(t.primary_host) LIKE $1)`;
  }
  params.push(limit);

  const result = await controlPool.query(
    `SELECT
       t.id,
       t.slug,
       t.display_name,
       t.lifecycle_state,
       t.primary_host,
       t.created_at,
       COALESCE(r.students_count, 0) AS students_count,
       COALESCE(r.teachers_count, 0) AS teachers_count,
       COALESCE(r.guardians_count, 0) AS guardians_count,
       COALESCE(r.staff_count, 0) AS staff_count,
       COALESCE(r.school_accounts_active, 0) AS school_accounts_active,
       r.last_refreshed_at,
       COALESCE(r.last_job_status, 'pending') AS last_job_status,
       COALESCE(r.last_error_code, '') AS last_error_code
     FROM tenants t
     LEFT JOIN tenant_usage_rollups r ON r.tenant_id = t.id
     ${where}
     ORDER BY t.created_at DESC
     LIMIT $${params.length}`,
    params,
  );

  const schools = result.rows.map((row) => mapRow(row as Record<string, unknown>));
  const fleet = await fleetTotals(controlPool);
  return { schools, fleet };
}

export { TENANT_USAGE_ROLLUP_VERSION };