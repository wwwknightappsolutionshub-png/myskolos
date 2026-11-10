import type { Pool } from 'pg';
import { TenantResolutionError } from './errors.js';

export type TenantLifecycle =
  | 'REQUESTED'
  | 'VALIDATED'
  | 'DB_CREATED'
  | 'ROLE_CREATED'
  | 'MIGRATIONS_APPLIED'
  | 'BASE_DATA_SEEDED'
  | 'HEALTH_CHECKED'
  | 'DOMAIN_READY'
  | 'ACTIVE'
  | 'FAILED_RETRYABLE'
  | 'FAILED_TERMINAL'
  | 'SUSPENDING'
  | 'SUSPENDED'
  | 'OFFBOARDING'
  | 'EXPORT_READY'
  | 'RETENTION_HOLD'
  | 'DELETION_PENDING'
  | 'DELETED';

export interface TenantRecord {
  id: string;
  slug: string;
  displayName: string;
  lifecycleState: TenantLifecycle;
  primaryHost: string;
  dbName: string;
  dbRole: string;
  secretRef: string;
  schemaVersion: string | null;
}

function mapRow(row: Record<string, unknown>): TenantRecord {
  return {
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

export class TenantRegistry {
  constructor(private readonly controlPool: Pool) {}

  async findByHost(host: string): Promise<TenantRecord | null> {
    const normalized = host.trim().toLowerCase();
    const result = await this.controlPool.query(
      `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
       FROM tenants WHERE lower(primary_host) = $1`,
      [normalized],
    );
    if (!result.rowCount) return null;
    return mapRow(result.rows[0] as Record<string, unknown>);
  }

  async getById(tenantId: string): Promise<TenantRecord | null> {
    const result = await this.controlPool.query(
      `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
       FROM tenants WHERE id = $1`,
      [tenantId],
    );
    if (!result.rowCount) return null;
    return mapRow(result.rows[0] as Record<string, unknown>);
  }

  /**
   * Resolve a verified host to an ACTIVE tenant. Fail closed otherwise.
   * Client-supplied tenant IDs / DB names are never used as authority.
   */
  async resolveActiveByHost(host: string): Promise<TenantRecord> {
    const tenant = await this.findByHost(host);
    if (!tenant) {
      throw new TenantResolutionError('TENANT_UNKNOWN', 'Unknown or unverified tenant host');
    }
    if (tenant.lifecycleState === 'SUSPENDED' || tenant.lifecycleState === 'SUSPENDING') {
      throw new TenantResolutionError('TENANT_SUSPENDED', 'Tenant is suspended');
    }
    if (tenant.lifecycleState !== 'ACTIVE') {
      throw new TenantResolutionError('TENANT_NOT_ACTIVE', 'Tenant is not active');
    }
    return tenant;
  }
}
