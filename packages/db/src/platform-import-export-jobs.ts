import type { PoolClient } from 'pg';
import type { Pool } from 'pg';
import type { TenantConnectionManager } from './connection-manager.js';
import type { TenantRecord } from './registry.js';

export const EXPORT_JOBS_POLICY = {
  implemented: false as const,
  code: 'EXPORT_JOBS_DEFERRED',
  note: 'Async /api/v1/export-jobs remains fail-closed (CR-12). Monitor shows import jobs only.',
};

export type PlatformTenantImportJob = {
  id: string;
  tenantId: string;
  tenantSlug: string;
  importNumber: string;
  entityType: string;
  status: string;
  rowCount: number;
  validCount: number;
  invalidCount: number;
  createdCount: number;
  skippedCount: number;
  updatedAt: string;
  committedAt: string | null;
};

export type PlatformImportExportJobMonitor = {
  generatedAt: string;
  exportJobs: typeof EXPORT_JOBS_POLICY;
  fleet: {
    tenantsScanned: number;
    tenantsUnreachable: number;
    importJobsTotal: number;
    byStatus: Record<string, number>;
    byEntityType: Record<string, number>;
  };
  tenantSummaries: Array<{
    tenantId: string;
    slug: string;
    displayName: string;
    reachable: boolean;
    importJobCount: number;
    latestStatus: string | null;
    latestUpdatedAt: string | null;
  }>;
  recentImports: PlatformTenantImportJob[];
};

type TenantImportSnapshot = {
  counts: Array<{ status: string; entity_type: string; c: number }>;
  recent: Array<Record<string, unknown>>;
};

async function queryTenantImportSnapshot(
  client: PoolClient,
  perTenantLimit: number,
): Promise<TenantImportSnapshot> {
  const counts = await client.query(
    `SELECT status, entity_type, COUNT(*)::int AS c
     FROM import_jobs
     GROUP BY status, entity_type`,
  );
  const recent = await client.query(
    `SELECT id, import_number, entity_type, status, row_count, valid_count, invalid_count,
            created_count, skipped_count, updated_at, committed_at
     FROM import_jobs
     ORDER BY updated_at DESC
     LIMIT $1`,
    [perTenantLimit],
  );
  return {
    counts: counts.rows.map((r) => ({
      status: String(r.status),
      entity_type: String(r.entity_type),
      c: Number(r.c),
    })),
    recent: recent.rows as Array<Record<string, unknown>>,
  };
}

function mapTenantRow(row: Record<string, unknown>): TenantRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    displayName: String(row.display_name),
    lifecycleState: String(row.lifecycle_state) as TenantRecord['lifecycleState'],
    primaryHost: String(row.primary_host),
    dbName: String(row.db_name),
    dbRole: String(row.db_role),
    secretRef: String(row.secret_ref),
    schemaVersion: row.schema_version ? String(row.schema_version) : null,
  };
}

function mapImportJob(
  tenant: TenantRecord,
  row: Record<string, unknown>,
): PlatformTenantImportJob {
  return {
    id: String(row.id),
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    importNumber: String(row.import_number),
    entityType: String(row.entity_type),
    status: String(row.status),
    rowCount: Number(row.row_count ?? 0),
    validCount: Number(row.valid_count ?? 0),
    invalidCount: Number(row.invalid_count ?? 0),
    createdCount: Number(row.created_count ?? 0),
    skippedCount: Number(row.skipped_count ?? 0),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
    committedAt:
      row.committed_at == null ? null : new Date(row.committed_at as string | Date).toISOString(),
  };
}

export async function getPlatformImportExportJobMonitor(
  controlPool: Pool,
  connections: TenantConnectionManager,
  opts: { tenantId?: string; q?: string; perTenantLimit?: number; maxTenants?: number } = {},
): Promise<PlatformImportExportJobMonitor> {
  const perTenantLimit = Math.min(Math.max(opts.perTenantLimit ?? 5, 1), 20);
  const maxTenants = Math.min(Math.max(opts.maxTenants ?? 40, 1), 100);
  const q = opts.q?.trim().toLowerCase() ?? '';

  const params: unknown[] = [];
  let sql = `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
     FROM tenants
     WHERE lifecycle_state = 'ACTIVE'`;

  if (opts.tenantId) {
    params.push(opts.tenantId);
    sql += ` AND id = $${params.length}`;
  } else if (q) {
    params.push(`%${q}%`);
    sql += ` AND (lower(slug) LIKE $${params.length} OR lower(display_name) LIKE $${params.length})`;
  }

  params.push(maxTenants);
  sql += ` ORDER BY display_name LIMIT $${params.length}`;

  const tenants = await controlPool.query(sql, params);

  const byStatus: Record<string, number> = {};
  const byEntityType: Record<string, number> = {};
  let importJobsTotal = 0;
  let tenantsUnreachable = 0;
  const recentImports: PlatformTenantImportJob[] = [];
  const tenantSummaries: PlatformImportExportJobMonitor['tenantSummaries'] = [];

  for (const row of tenants.rows as Array<Record<string, unknown>>) {
    const tenant = mapTenantRow(row);
    try {
      const snap = await connections.withTenantClient(tenant, (client) =>
        queryTenantImportSnapshot(client, perTenantLimit),
      );
      let tenantJobCount = 0;
      for (const c of snap.counts) {
        tenantJobCount += c.c;
        byStatus[c.status] = (byStatus[c.status] ?? 0) + c.c;
        byEntityType[c.entity_type] = (byEntityType[c.entity_type] ?? 0) + c.c;
        importJobsTotal += c.c;
      }
      const latest = snap.recent[0];
      tenantSummaries.push({
        tenantId: tenant.id,
        slug: tenant.slug,
        displayName: tenant.displayName,
        reachable: true,
        importJobCount: tenantJobCount,
        latestStatus: latest ? String(latest.status) : null,
        latestUpdatedAt: latest
          ? new Date(latest.updated_at as string | Date).toISOString()
          : null,
      });
      for (const jobRow of snap.recent) {
        recentImports.push(mapImportJob(tenant, jobRow));
      }
    } catch {
      tenantsUnreachable += 1;
      tenantSummaries.push({
        tenantId: tenant.id,
        slug: tenant.slug,
        displayName: tenant.displayName,
        reachable: false,
        importJobCount: 0,
        latestStatus: null,
        latestUpdatedAt: null,
      });
    }
  }

  recentImports.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    generatedAt: new Date().toISOString(),
    exportJobs: EXPORT_JOBS_POLICY,
    fleet: {
      tenantsScanned: tenants.rowCount ?? 0,
      tenantsUnreachable,
      importJobsTotal,
      byStatus,
      byEntityType,
    },
    tenantSummaries,
    recentImports: recentImports.slice(0, 100),
  };
}