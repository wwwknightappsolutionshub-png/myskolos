import { access, constants } from 'node:fs/promises';
import type { Pool } from 'pg';
import type { TenantConnectionManager } from './connection-manager.js';
import type { TenantRecord } from './registry.js';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { resolvePrivateFileRoot } from './file-storage.js';
import { readWorkerHeartbeat } from './infrastructure-settings.js';

export type PlatformMaintenanceWindow = {
  id: string;
  title: string;
  summary: string;
  status: 'scheduled' | 'active' | 'completed' | 'cancelled';
  startsAt: string;
  endsAt: string;
  updatedAt: string;
};

export type PlatformOperationsHealth = {
  generatedAt: string;
  scopeNote: string;
  controlPlane: { reachable: boolean };
  databases: {
    tenantsScanned: number;
    reachable: number;
    unreachable: number;
    samples: Array<{ tenantId: string; slug: string; reachable: boolean }>;
  };
  storage: { kind: 'local_private_files'; rootConfigured: boolean; reachable: boolean };
  workers: {
    heartbeat: { state: 'ok' | 'unavailable'; ageSeconds: number | null };
    receipts24h: { applied: number; duplicate: number; failed: number; total: number };
  };
  incidents: { open: number; closed: number };
  errorTrends: Array<{ day: string; workerFailed: number; auditFailed: number }>;
  maintenance: PlatformMaintenanceWindow[];
};

function mapTenant(row: Record<string, unknown>): TenantRecord {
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

function mapWindow(row: Record<string, unknown>): PlatformMaintenanceWindow {
  return {
    id: String(row.id),
    title: String(row.title),
    summary: String(row.summary ?? ''),
    status: String(row.status) as PlatformMaintenanceWindow['status'],
    startsAt: new Date(row.starts_at as string | Date).toISOString(),
    endsAt: new Date(row.ends_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

async function writeAudit(
  pool: Pool,
  actorId: string,
  action: string,
  meta: Record<string, unknown>,
): Promise<void> {
  await pool.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
     VALUES ($1, 'platform', $2, null, $3, 'success', $4::jsonb)`,
    [newId(), actorId, action, JSON.stringify(meta)],
  );
}

export async function listPlatformMaintenanceWindows(pool: Pool): Promise<PlatformMaintenanceWindow[]> {
  const result = await pool.query(
    `SELECT * FROM platform_maintenance_windows ORDER BY starts_at DESC LIMIT 50`,
  );
  return result.rows.map((r) => mapWindow(r as Record<string, unknown>));
}

export async function upsertPlatformMaintenanceWindow(
  pool: Pool,
  input: {
    actorId: string;
    id?: string;
    title: string;
    summary?: string;
    status?: PlatformMaintenanceWindow['status'];
    startsAt: string;
    endsAt: string;
  },
): Promise<PlatformMaintenanceWindow> {
  const title = String(input.title).trim();
  if (title.length < 3) throw new TenantAccessError('MAINTENANCE_INVALID', 'title required');
  const starts = new Date(input.startsAt);
  const ends = new Date(input.endsAt);
  if (Number.isNaN(starts.getTime()) || Number.isNaN(ends.getTime()) || ends <= starts) {
    throw new TenantAccessError('MAINTENANCE_INVALID', 'endsAt must be after startsAt');
  }
  const statuses: PlatformMaintenanceWindow['status'][] = [
    'scheduled',
    'active',
    'completed',
    'cancelled',
  ];
  const status = statuses.find((s) => s === input.status) ?? 'scheduled';
  const id = input.id?.trim() || newId();
  await pool.query(
    `INSERT INTO platform_maintenance_windows (
      id, title, summary, status, starts_at, ends_at, created_by_platform_account_id
    ) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      summary = EXCLUDED.summary,
      status = EXCLUDED.status,
      starts_at = EXCLUDED.starts_at,
      ends_at = EXCLUDED.ends_at,
      updated_at = now()`,
    [id, title, String(input.summary ?? ''), status, starts.toISOString(), ends.toISOString(), input.actorId],
  );
  await writeAudit(pool, input.actorId, 'platform.maintenance.upsert', { id, status });
  const row = await pool.query(`SELECT * FROM platform_maintenance_windows WHERE id = $1`, [id]);
  return mapWindow(row.rows[0] as Record<string, unknown>);
}

export async function getPlatformOperationsHealth(
  controlPool: Pool,
  connections: TenantConnectionManager,
  opts: { maxTenants?: number } = {},
): Promise<PlatformOperationsHealth> {
  const maxTenants = Math.min(Math.max(opts.maxTenants ?? 20, 1), 40);
  let controlReachable = false;
  try {
    await controlPool.query('SELECT 1');
    controlReachable = true;
  } catch {
    controlReachable = false;
  }

  const tenants = await controlPool.query(
    `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
     FROM tenants WHERE lifecycle_state = 'ACTIVE' ORDER BY display_name LIMIT $1`,
    [maxTenants],
  );
  const samples: PlatformOperationsHealth['databases']['samples'] = [];
  let reachable = 0;
  let unreachable = 0;
  for (const row of tenants.rows as Array<Record<string, unknown>>) {
    const tenant = mapTenant(row);
    try {
      await connections.withTenantClient(tenant, (c) => c.query('SELECT 1 AS ok'));
      reachable += 1;
      samples.push({ tenantId: tenant.id, slug: tenant.slug, reachable: true });
    } catch {
      unreachable += 1;
      samples.push({ tenantId: tenant.id, slug: tenant.slug, reachable: false });
    }
  }

  const root = resolvePrivateFileRoot();
  let storageReachable = false;
  try {
    await access(root, constants.R_OK);
    storageReachable = true;
  } catch {
    try {
      const { mkdir } = await import('node:fs/promises');
      await mkdir(root, { recursive: true });
      storageReachable = true;
    } catch {
      storageReachable = false;
    }
  }

  const heartbeat = await readWorkerHeartbeat(controlPool);
  const receipts = await controlPool.query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE outcome = 'applied')::int AS applied,
       COUNT(*) FILTER (WHERE outcome = 'duplicate')::int AS duplicate,
       COUNT(*) FILTER (WHERE outcome = 'failed')::int AS failed
     FROM worker_job_receipts
     WHERE created_at > now() - interval '24 hours'`,
  );
  const incidents = await controlPool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'open')::int AS open,
       COUNT(*) FILTER (WHERE status = 'closed')::int AS closed
     FROM platform_incidents`,
  );

  const workerDays = await controlPool.query(
    `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
            COUNT(*) FILTER (WHERE outcome = 'failed')::int AS failed
     FROM worker_job_receipts
     WHERE created_at > now() - interval '7 days'
     GROUP BY 1`,
  );
  const auditDays = await controlPool.query(
    `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
            COUNT(*)::int AS failed
     FROM audit_events
     WHERE created_at > now() - interval '7 days'
       AND (lower(outcome) LIKE '%fail%' OR lower(outcome) LIKE '%deny%')
     GROUP BY 1`,
  );
  const byDay = new Map<string, { workerFailed: number; auditFailed: number }>();
  for (const r of workerDays.rows) {
    const day = String(r.day);
    byDay.set(day, { workerFailed: Number(r.failed), auditFailed: 0 });
  }
  for (const r of auditDays.rows) {
    const day = String(r.day);
    const cur = byDay.get(day) ?? { workerFailed: 0, auditFailed: 0 };
    cur.auditFailed = Number(r.failed);
    byDay.set(day, cur);
  }
  const errorTrends = [...byDay.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([day, v]) => ({ day, ...v }));

  const maintenance = await listPlatformMaintenanceWindows(controlPool);

  return {
    generatedAt: new Date().toISOString(),
    scopeNote:
      'Local Target A probes: control DB, sampled ACTIVE tenant DBs (SELECT 1), local private-file root, worker heartbeat/receipts, incident rows. Not Contabo, APM, or GA.',
    controlPlane: { reachable: controlReachable },
    databases: {
      tenantsScanned: tenants.rowCount ?? 0,
      reachable,
      unreachable,
      samples,
    },
    storage: {
      kind: 'local_private_files',
      rootConfigured: Boolean(process.env.PRIVATE_FILE_ROOT?.trim()),
      reachable: storageReachable,
    },
    workers: {
      heartbeat: {
        state: heartbeat.state,
        ageSeconds: heartbeat.ageSeconds,
      },
      receipts24h: {
        applied: Number(receipts.rows[0]?.applied ?? 0),
        duplicate: Number(receipts.rows[0]?.duplicate ?? 0),
        failed: Number(receipts.rows[0]?.failed ?? 0),
        total: Number(receipts.rows[0]?.total ?? 0),
      },
    },
    incidents: {
      open: Number(incidents.rows[0]?.open ?? 0),
      closed: Number(incidents.rows[0]?.closed ?? 0),
    },
    errorTrends,
    maintenance,
  };
}
