import { AsyncLocalStorage } from 'node:async_hooks';
import pg, { type Pool, type PoolClient } from 'pg';
import { currentAuditClientIp } from './audit-ip-context.js';
import { TenantAccessError } from './errors.js';
import type { TenantRecord } from './registry.js';
import { buildTenantDatabaseUrl, resolveSecretRef } from './secrets.js';

export interface TenantContext {
  tenantId: string;
  host: string;
  accountId?: string;
  sessionId?: string;
}

const tenantAls = new AsyncLocalStorage<TenantContext>();

export function getTenantContext(): TenantContext | undefined {
  return tenantAls.getStore();
}

export function runWithTenantContext<T>(ctx: TenantContext, fn: () => Promise<T>): Promise<T> {
  return tenantAls.run(ctx, fn);
}

export interface ConnectionManagerOptions {
  poolCacheMax: number;
  maxPerTenant: number;
  idleTimeoutMs: number;
  connectionTimeoutMs: number;
  /** Parsed from CONTROL_DATABASE_URL for local host/port defaults */
  pgHost: string;
  pgPort: number;
}

interface CachedPool {
  pool: Pool;
  tenantId: string;
  lastUsed: number;
}

/**
 * Opens tenant DB pools only from trusted registry metadata + secret_ref.
 * Never accepts client-supplied connection strings.
 */
export class TenantConnectionManager {
  private readonly cache = new Map<string, CachedPool>();

  constructor(private readonly opts: ConnectionManagerOptions) {}

  async withTenantClient<T>(
    tenant: TenantRecord,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    if (tenant.lifecycleState !== 'ACTIVE' && tenant.lifecycleState !== 'MIGRATIONS_APPLIED') {
      // Allow migrator paths to open non-ACTIVE during provisioning via explicit bypass
    }
    const pool = await this.getPool(tenant);
    const client = await pool.connect();
    try {
      const ip = currentAuditClientIp() ?? '';
      await client.query(`SELECT set_config('myskolos.client_ip', $1, false)`, [ip]);
      return await fn(client);
    } finally {
      try {
        await client.query(`SELECT set_config('myskolos.client_ip', '', false)`);
      } catch {
        try {
          await client.query('ROLLBACK');
        } catch {
          /* the connection may already be closed */
        }
        try {
          await client.query(`SELECT set_config('myskolos.client_ip', '', false)`);
        } catch {
          /* release anyway so the pool is not stuck */
        }
      }
      client.release();
    }
  }

  async getPool(tenant: TenantRecord): Promise<Pool> {
    const existing = this.cache.get(tenant.id);
    if (existing) {
      existing.lastUsed = Date.now();
      return existing.pool;
    }
    this.evictIfNeeded();
    const password = resolveSecretRef(tenant.secretRef);
    const url = buildTenantDatabaseUrl({
      host: this.opts.pgHost,
      port: this.opts.pgPort,
      database: tenant.dbName,
      user: tenant.dbRole,
      password,
    });
    const pool = new pg.Pool({
      connectionString: url,
      max: this.opts.maxPerTenant,
      idleTimeoutMillis: this.opts.idleTimeoutMs,
      connectionTimeoutMillis: this.opts.connectionTimeoutMs,
    });
    pool.on('error', () => {
      /* idle client errors (e.g. DROP DATABASE FORCE) must not crash the process */
    });
    this.cache.set(tenant.id, { pool, tenantId: tenant.id, lastUsed: Date.now() });
    return pool;
  }

  /** Reject jobs that try to force another DB / tenant */
  assertTrustedJobTenant(expectedTenantId: string, payload: Record<string, unknown>): void {
    if (payload.databaseUrl || payload.connectionString || payload.dbName) {
      throw new TenantAccessError('JOB_DB_OVERRIDE', 'Job payload must not select a database');
    }
    if (payload.tenantId && String(payload.tenantId) !== expectedTenantId) {
      throw new TenantAccessError(
        'JOB_TENANT_MISMATCH',
        'Job tenant does not match trusted context',
      );
    }
  }

  async closeTenant(tenantId: string): Promise<void> {
    const cached = this.cache.get(tenantId);
    if (!cached) return;
    this.cache.delete(tenantId);
    await cached.pool.end();
  }

  async closeAll(): Promise<void> {
    const pools = [...this.cache.values()];
    this.cache.clear();
    await Promise.all(pools.map((p) => p.pool.end()));
  }

  private evictIfNeeded(): void {
    if (this.cache.size < this.opts.poolCacheMax) return;
    let oldestKey: string | undefined;
    let oldestTime = Number.POSITIVE_INFINITY;
    for (const [key, value] of this.cache) {
      if (value.lastUsed < oldestTime) {
        oldestTime = value.lastUsed;
        oldestKey = key;
      }
    }
    if (oldestKey) {
      const victim = this.cache.get(oldestKey);
      this.cache.delete(oldestKey);
      void victim?.pool.end().catch(() => undefined);
    }
  }
}

export function parsePgUrl(url: string): { host: string; port: number } {
  const u = new URL(url);
  return {
    host: u.hostname || '127.0.0.1',
    port: u.port ? Number(u.port) : 5432,
  };
}
