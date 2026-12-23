import pg, { type Pool } from 'pg';
import { applyMigrations } from '../migrate.js';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import { TenantProvisioner, type ProvisionInput } from '../provisioning.js';
import { TenantRegistry, type TenantRecord } from '../registry.js';

/** Tenants still owned by a live TestEnv in this process (avoids cross-suite DROP races). */
const activeTenantIds = new Set<string>();

export interface TestEnv {
  controlPool: Pool;
  adminUrl: string;
  registry: TenantRegistry;
  provisioner: TenantProvisioner;
  connections: TenantConnectionManager;
  /** Tenants provisioned by this env — destroyed only for this env. */
  ownedTenantIds: string[];
}

export async function createTestEnv(): Promise<TestEnv> {
  const controlUrl =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const adminUrl =
    process.env.LOCAL_PG_ADMIN_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';

  const controlPool = new pg.Pool({ connectionString: controlUrl, max: 5 });
  controlPool.on('error', () => {
    /* ignore idle termination during DROP DATABASE FORCE in tests */
  });
  await applyMigrations(controlPool, 'control');

  // Best-effort orphan cleanup — never drop tenants owned by another live TestEnv in-process.
  await cleanupTestTenants(controlPool, adminUrl, { skipActive: true });

  const { host, port } = parsePgUrl(controlUrl);
  const registry = new TenantRegistry(controlPool);
  const baseProvisioner = new TenantProvisioner({
    controlPool,
    adminUrl,
    trustedHostSuffix: '.localhost',
  });
  const ownedTenantIds: string[] = [];
  // Proxy keeps suspend/reactivate/etc. while tracking owned tenant IDs for isolation.
  const provisioner = new Proxy(baseProvisioner, {
    get(target, prop, receiver) {
      if (prop === 'provision') {
        return async (input: ProvisionInput): Promise<TenantRecord> => {
          const record = await target.provision(input);
          ownedTenantIds.push(record.id);
          activeTenantIds.add(record.id);
          return record;
        };
      }
      const value = Reflect.get(target, prop, receiver) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  const connections = new TenantConnectionManager({
    poolCacheMax: 10,
    maxPerTenant: 2,
    idleTimeoutMs: 10_000,
    connectionTimeoutMs: 5_000,
    pgHost: host,
    pgPort: port,
  });

  return { controlPool, adminUrl, registry, provisioner, connections, ownedTenantIds };
}

export async function cleanupTestTenants(
  controlPool: Pool,
  adminUrl: string,
  opts: { skipActive?: boolean; onlyIds?: string[] } = {},
): Promise<void> {
  const rows = await controlPool.query<{ db_name: string; db_role: string; id: string }>(
    opts.onlyIds && opts.onlyIds.length > 0
      ? {
          text: `SELECT id, db_name, db_role FROM tenants WHERE id = ANY($1::uuid[])`,
          values: [opts.onlyIds],
        }
      : {
          text: `SELECT id, db_name, db_role FROM tenants WHERE slug LIKE 'test-%' OR primary_host LIKE '%.test.localhost'`,
          values: [],
        },
  );
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    for (const row of rows.rows) {
      if (opts.skipActive && activeTenantIds.has(row.id)) continue;
      await admin
        .query(`DROP DATABASE IF EXISTS ${qi(row.db_name)} WITH (FORCE)`)
        .catch(() => undefined);
      await admin.query(`DROP ROLE IF EXISTS ${qi(row.db_role)}`).catch(() => undefined);
      await controlPool.query(`DELETE FROM support_grants WHERE tenant_id = $1`, [row.id]);
      await controlPool.query(`DELETE FROM worker_job_receipts WHERE tenant_id = $1`, [row.id]);
      await controlPool.query(`DELETE FROM tenants WHERE id = $1`, [row.id]);
      activeTenantIds.delete(row.id);
    }
  } finally {
    await admin.end();
  }
}

function qi(ident: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(ident)) throw new Error('bad ident');
  return `"${ident}"`;
}

export async function destroyTestEnv(env: TestEnv): Promise<void> {
  try {
    await env.connections.closeAll();
  } catch {
    /* DROP DATABASE FORCE during cleanup can briefly upset the server; tests already finished. */
  }
  try {
    if (env.ownedTenantIds.length > 0) {
      await cleanupTestTenants(env.controlPool, env.adminUrl, {
        onlyIds: [...env.ownedTenantIds],
      });
    }
  } catch {
    /* Orphan test tenants are swept on the next createTestEnv() cleanup pass. */
  }
  for (const id of env.ownedTenantIds) activeTenantIds.delete(id);
  env.ownedTenantIds.length = 0;
  await env.controlPool.end().catch(() => undefined);
}
