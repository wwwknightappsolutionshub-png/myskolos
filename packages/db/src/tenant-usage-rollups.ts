import type { Pool, PoolClient } from 'pg';
import { newId } from './migrate.js';
import { resolvePlatformFeatureFlag } from './platform-feature-flags.js';
import type { TenantConnectionManager } from './connection-manager.js';
import type { TenantRecord } from './registry.js';

export const TENANT_USAGE_ROLLUP_VERSION = 'v1';

export type TenantUsageCounts = {
  studentsCount: number;
  teachersCount: number;
  guardiansCount: number;
  staffCount: number;
  schoolAccountsActive: number;
};

export type TenantUsageRollupRow = TenantUsageCounts & {
  tenantId: string;
  slug: string;
  displayName: string;
  lifecycleState: string;
  lastRefreshedAt: string | null;
  lastJobStatus: string;
  lastErrorCode: string;
  rollupVersion: string;
};

export type FleetUsageTotals = TenantUsageCounts & {
  tenantsWithRollups: number;
  activeTenants: number;
};

const COUNT_SQL = `
SELECT
  (SELECT COUNT(*)::int FROM student_profiles WHERE status = 'active') AS students_count,
  (SELECT COUNT(*)::int FROM guardians) AS guardians_count,
  (SELECT COUNT(*)::int FROM staff_profiles WHERE employment_status = 'active') AS staff_count,
  (SELECT COUNT(*)::int
     FROM school_accounts sa
     INNER JOIN account_roles ar ON ar.account_id = sa.id
     WHERE ar.role_id = 'teacher' AND sa.status = 'active') AS teachers_count,
  (SELECT COUNT(*)::int FROM school_accounts WHERE status = 'active') AS school_accounts_active
`;

export async function queryTenantUsageCounts(client: PoolClient): Promise<TenantUsageCounts> {
  const result = await client.query<{
    students_count: number;
    guardians_count: number;
    staff_count: number;
    teachers_count: number;
    school_accounts_active: number;
  }>(COUNT_SQL);
  const row = result.rows[0];
  if (!row) {
    throw new Error('USAGE_COUNT_EMPTY');
  }
  return {
    studentsCount: row.students_count,
    teachersCount: row.teachers_count,
    guardiansCount: row.guardians_count,
    staffCount: row.staff_count,
    schoolAccountsActive: row.school_accounts_active,
  };
}

function mapRollupRow(r: Record<string, unknown>): TenantUsageRollupRow {
  return {
    tenantId: String(r.tenant_id),
    slug: String(r.slug),
    displayName: String(r.display_name),
    lifecycleState: String(r.lifecycle_state),
    studentsCount: Number(r.students_count ?? 0),
    teachersCount: Number(r.teachers_count ?? 0),
    guardiansCount: Number(r.guardians_count ?? 0),
    staffCount: Number(r.staff_count ?? 0),
    schoolAccountsActive: Number(r.school_accounts_active ?? 0),
    lastRefreshedAt: r.last_refreshed_at ? String(r.last_refreshed_at) : null,
    lastJobStatus: String(r.last_job_status ?? 'pending'),
    lastErrorCode: String(r.last_error_code ?? ''),
    rollupVersion: String(r.rollup_version ?? TENANT_USAGE_ROLLUP_VERSION),
  };
}

export async function listTenantUsageRollups(
  controlPool: Pool,
  opts: { q?: string; limit?: number } = {},
): Promise<{ rollups: TenantUsageRollupRow[]; fleet: FleetUsageTotals }> {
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
       t.id AS tenant_id,
       t.slug,
       t.display_name,
       t.lifecycle_state,
       COALESCE(r.students_count, 0) AS students_count,
       COALESCE(r.teachers_count, 0) AS teachers_count,
       COALESCE(r.guardians_count, 0) AS guardians_count,
       COALESCE(r.staff_count, 0) AS staff_count,
       COALESCE(r.school_accounts_active, 0) AS school_accounts_active,
       r.last_refreshed_at,
       COALESCE(r.last_job_status, 'pending') AS last_job_status,
       COALESCE(r.last_error_code, '') AS last_error_code,
       COALESCE(r.rollup_version, '${TENANT_USAGE_ROLLUP_VERSION}') AS rollup_version
     FROM tenants t
     LEFT JOIN tenant_usage_rollups r ON r.tenant_id = t.id
     ${where}
     ORDER BY t.display_name ASC
     LIMIT $${params.length}`,
    params,
  );

  const rollups = result.rows.map((row) => mapRollupRow(row as Record<string, unknown>));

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
  const fleet: FleetUsageTotals = {
    activeTenants: Number(f.active_tenants),
    tenantsWithRollups: Number(f.tenants_with_rollups),
    studentsCount: Number(f.students),
    teachersCount: Number(f.teachers),
    guardiansCount: Number(f.guardians),
    staffCount: Number(f.staff),
    schoolAccountsActive: Number(f.accounts),
  };

  return { rollups, fleet };
}

/** ADR-017 B4: per-school population counts for platform fleet view (no cross-tenant user rows). */
export async function getPlatformSchoolUsersFleet(
  controlPool: Pool,
  opts: { q?: string; limit?: number } = {},
): Promise<{ rollups: TenantUsageRollupRow[]; fleet: FleetUsageTotals }> {
  return listTenantUsageRollups(controlPool, opts);
}

export async function getTenantUsageRollup(
  controlPool: Pool,
  tenantId: string,
): Promise<TenantUsageRollupRow | null> {
  const result = await controlPool.query(
    `SELECT
       t.id AS tenant_id,
       t.slug,
       t.display_name,
       t.lifecycle_state,
       COALESCE(r.students_count, 0) AS students_count,
       COALESCE(r.teachers_count, 0) AS teachers_count,
       COALESCE(r.guardians_count, 0) AS guardians_count,
       COALESCE(r.staff_count, 0) AS staff_count,
       COALESCE(r.school_accounts_active, 0) AS school_accounts_active,
       r.last_refreshed_at,
       COALESCE(r.last_job_status, 'pending') AS last_job_status,
       COALESCE(r.last_error_code, '') AS last_error_code,
       COALESCE(r.rollup_version, '${TENANT_USAGE_ROLLUP_VERSION}') AS rollup_version
     FROM tenants t
     LEFT JOIN tenant_usage_rollups r ON r.tenant_id = t.id
     WHERE t.id = $1`,
    [tenantId],
  );
  if (!result.rowCount) return null;
  return mapRollupRow(result.rows[0] as Record<string, unknown>);
}

async function markRollupRunning(
  controlPool: Pool,
  tenantId: string,
  jobId: string,
  triggeredBy: string,
): Promise<void> {
  await controlPool.query(
    `INSERT INTO tenant_usage_rollup_jobs (id, tenant_id, status, rollup_version, triggered_by)
     VALUES ($1, $2, 'running', $3, $4)`,
    [jobId, tenantId, TENANT_USAGE_ROLLUP_VERSION, triggeredBy],
  );
  await controlPool.query(
    `INSERT INTO tenant_usage_rollups (tenant_id, last_job_status, rollup_version, updated_at)
     VALUES ($1, 'running', $2, now())
     ON CONFLICT (tenant_id) DO UPDATE SET last_job_status = 'running', updated_at = now()`,
    [tenantId, TENANT_USAGE_ROLLUP_VERSION],
  );
}

async function completeRollupSuccess(
  controlPool: Pool,
  jobId: string,
  tenantId: string,
  counts: TenantUsageCounts,
  triggeredBy: string,
): Promise<void> {
  await controlPool.query(
    `UPDATE tenant_usage_rollup_jobs
     SET status = 'success',
         finished_at = now(),
         students_count = $2,
         teachers_count = $3,
         guardians_count = $4,
         staff_count = $5,
         triggered_by = $6
     WHERE id = $1`,
    [
      jobId,
      counts.studentsCount,
      counts.teachersCount,
      counts.guardiansCount,
      counts.staffCount,
      triggeredBy,
    ],
  );
  await controlPool.query(
    `INSERT INTO tenant_usage_rollups (
       tenant_id, students_count, teachers_count, guardians_count, staff_count,
       school_accounts_active, last_refreshed_at, last_job_status, last_error_code,
       rollup_version, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6, now(), 'success', '', $7, now())
     ON CONFLICT (tenant_id) DO UPDATE SET
       students_count = EXCLUDED.students_count,
       teachers_count = EXCLUDED.teachers_count,
       guardians_count = EXCLUDED.guardians_count,
       staff_count = EXCLUDED.staff_count,
       school_accounts_active = EXCLUDED.school_accounts_active,
       last_refreshed_at = EXCLUDED.last_refreshed_at,
       last_job_status = 'success',
       last_error_code = '',
       rollup_version = EXCLUDED.rollup_version,
       updated_at = now()`,
  [
    tenantId,
    counts.studentsCount,
    counts.teachersCount,
    counts.guardiansCount,
    counts.staffCount,
    counts.schoolAccountsActive,
    TENANT_USAGE_ROLLUP_VERSION,
  ],
  );
}

async function completeRollupFailed(
  controlPool: Pool,
  jobId: string,
  tenantId: string,
  errorCode: string,
  triggeredBy: string,
): Promise<void> {
  await controlPool.query(
    `UPDATE tenant_usage_rollup_jobs
     SET status = 'failed', finished_at = now(), error_code = $2, triggered_by = $3
     WHERE id = $1`,
    [jobId, errorCode.slice(0, 120), triggeredBy],
  );
  await controlPool.query(
    `INSERT INTO tenant_usage_rollups (tenant_id, last_job_status, last_error_code, rollup_version, updated_at)
     VALUES ($1, 'failed', $2, $3, now())
     ON CONFLICT (tenant_id) DO UPDATE SET
       last_job_status = 'failed',
       last_error_code = EXCLUDED.last_error_code,
       updated_at = now()`,
    [tenantId, errorCode.slice(0, 120), TENANT_USAGE_ROLLUP_VERSION],
  );
}

export type RollupRunResult = { status: 'success' | 'failed' | 'skipped'; errorCode?: string };

export async function runTenantUsageRollupForTenant(
  controlPool: Pool,
  connections: TenantConnectionManager,
  tenant: TenantRecord,
  opts: { triggeredBy: string },
): Promise<RollupRunResult> {
  if (tenant.lifecycleState !== 'ACTIVE') {
    return { status: 'skipped', errorCode: 'TENANT_NOT_ACTIVE' };
  }
  const rollupsEnabled = await resolvePlatformFeatureFlag(controlPool, {
    code: 'platform_usage_rollups',
    tenantId: tenant.id,
  });
  if (!rollupsEnabled) {
    return { status: 'skipped', errorCode: 'FEATURE_FLAG_DISABLED' };
  }
  const jobId = newId();
  await markRollupRunning(controlPool, tenant.id, jobId, opts.triggeredBy);
  try {
    const counts = await connections.withTenantClient(tenant, (client) => queryTenantUsageCounts(client));
    await completeRollupSuccess(controlPool, jobId, tenant.id, counts, opts.triggeredBy);
    return { status: 'success' };
  } catch {
    await completeRollupFailed(controlPool, jobId, tenant.id, 'TENANT_DB_ERROR', opts.triggeredBy);
    return { status: 'failed', errorCode: 'TENANT_DB_ERROR' };
  }
}

export async function runTenantUsageRollupsForAllActive(
  controlPool: Pool,
  connections: TenantConnectionManager,
  opts: { triggeredBy: string },
): Promise<{ results: Array<{ tenantId: string; status: string; errorCode?: string }> }> {
  const tenants = await controlPool.query<{
    id: string;
    slug: string;
    display_name: string;
    lifecycle_state: string;
    primary_host: string;
    db_name: string;
    db_role: string;
    secret_ref: string;
    schema_version: string | null;
  }>(
    `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
     FROM tenants WHERE lifecycle_state = 'ACTIVE' ORDER BY display_name`,
  );
  const results: Array<{ tenantId: string; status: string; errorCode?: string }> = [];
  for (const t of tenants.rows) {
    const record: TenantRecord = {
      id: t.id,
      slug: t.slug,
      displayName: t.display_name,
      lifecycleState: t.lifecycle_state as TenantRecord['lifecycleState'],
      primaryHost: t.primary_host,
      dbName: t.db_name,
      dbRole: t.db_role,
      secretRef: t.secret_ref,
      schemaVersion: t.schema_version,
    };
    const run = await runTenantUsageRollupForTenant(controlPool, connections, record, opts);
    results.push({
      tenantId: record.id,
      status: run.status,
      ...(run.errorCode !== undefined ? { errorCode: run.errorCode } : {}),
    });
  }
  return { results };
}