import pg, { type Pool } from 'pg';
import { TenantAccessError } from './errors.js';
import type { TenantConnectionManager } from './connection-manager.js';
import { TenantRegistry, type TenantLifecycle, type TenantRecord } from './registry.js';

function qi(ident: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(ident)) {
    throw new TenantAccessError('DROP_TENANT_BAD_IDENT', 'Invalid database identifier');
  }
  return `"${ident}"`;
}

export type DropTenantInput =
  | { host: string; slug?: never }
  | { slug: string; host?: never };

export async function dropTenantFull(input: {
  controlPool: Pool;
  adminUrl: string;
  connections?: TenantConnectionManager;
  target: DropTenantInput;
  allowHosts?: RegExp;
  allowSlugs?: RegExp;
}): Promise<{ tenantId: string; dbName: string; primaryHost: string }> {
  const registry = new TenantRegistry(input.controlPool);
  let tenant: TenantRecord | null =
    'host' in input.target && input.target.host
      ? await registry.findByHost(input.target.host.trim().toLowerCase())
      : null;
  if (!tenant && 'slug' in input.target && input.target.slug) {
    const r = await input.controlPool.query(
      `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
       FROM tenants WHERE lower(slug) = lower($1)`,
      [input.target.slug.trim()],
    );
    if (r.rowCount) {
      const row = r.rows[0]!;
      tenant = {
        id: String(row.id),
        slug: String(row.slug),
        displayName: String(row.display_name),
        lifecycleState: String(row.lifecycle_state) as TenantLifecycle,
        primaryHost: String(row.primary_host),
        dbName: String(row.db_name),
        dbRole: String(row.db_role),
        secretRef: String(row.secret_ref),
        schemaVersion: row.schema_version == null ? null : String(row.schema_version),
      };
    }
  }
  if (!tenant) {
    throw new TenantAccessError('DROP_TENANT_NOT_FOUND', 'Tenant not found');
  }

  if (input.allowHosts && !input.allowHosts.test(tenant.primaryHost)) {
    throw new TenantAccessError('DROP_TENANT_HOST_DENIED', 'Host not allowed for drop');
  }
  if (input.allowSlugs && !input.allowSlugs.test(tenant.slug)) {
    throw new TenantAccessError('DROP_TENANT_SLUG_DENIED', 'Slug not allowed for drop');
  }

  if (input.connections) {
    try {
      await input.connections.closeAll();
    } catch {
      /* best effort */
    }
  }

  const admin = new pg.Client({ connectionString: input.adminUrl });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${qi(tenant.dbName)} WITH (FORCE)`).catch(() => undefined);
    await admin.query(`DROP ROLE IF EXISTS ${qi(tenant.dbRole)}`).catch(() => undefined);
  } finally {
    await admin.end();
  }

  await input.controlPool.query(`DELETE FROM support_grants WHERE tenant_id = $1`, [tenant.id]);
  await input.controlPool.query(`DELETE FROM worker_job_receipts WHERE tenant_id = $1`, [tenant.id]);
  await input.controlPool.query(`DELETE FROM tenants WHERE id = $1`, [tenant.id]);

  return { tenantId: tenant.id, dbName: tenant.dbName, primaryHost: tenant.primaryHost };
}