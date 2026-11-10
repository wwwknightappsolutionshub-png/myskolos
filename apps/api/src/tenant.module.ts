import { Global, Inject, Module, OnModuleDestroy } from '@nestjs/common';
import pg, { type Pool } from 'pg';
import { loadEnv, type AppEnv } from '@myskolos/contracts';
import {
  TenantConnectionManager,
  TenantProvisioner,
  TenantRegistry,
  applyMigrations,
  parsePgUrl,
} from '@myskolos/db';

export const ENV = Symbol('ENV');
export const CONTROL_POOL = Symbol('CONTROL_POOL');
export const TENANT_REGISTRY = Symbol('TENANT_REGISTRY');
export const TENANT_CONNECTIONS = Symbol('TENANT_CONNECTIONS');
export const TENANT_PROVISIONER = Symbol('TENANT_PROVISIONER');

@Global()
@Module({
  providers: [
    {
      provide: ENV,
      useFactory: (): AppEnv => loadEnv(process.env),
    },
    {
      provide: CONTROL_POOL,
      inject: [ENV],
      useFactory: async (env: AppEnv): Promise<Pool> => {
        const pool = new pg.Pool({
          connectionString: env.CONTROL_DATABASE_URL,
          max: env.CONTROL_DATABASE_POOL_MAX,
        });
        pool.on('error', () => {
          /* fail closed on idle client errors; avoid process crash */
        });
        await applyMigrations(pool, 'control');
        return pool;
      },
    },
    {
      provide: TENANT_REGISTRY,
      inject: [CONTROL_POOL],
      useFactory: (pool: Pool) => new TenantRegistry(pool),
    },
    {
      provide: TENANT_CONNECTIONS,
      inject: [ENV],
      useFactory: (env: AppEnv) => {
        const { host, port } = parsePgUrl(env.CONTROL_DATABASE_URL);
        return new TenantConnectionManager({
          poolCacheMax: env.TENANT_DATABASE_POOL_CACHE_MAX,
          maxPerTenant: env.TENANT_DATABASE_POOL_MAX_PER_TENANT,
          idleTimeoutMs: env.TENANT_DATABASE_POOL_IDLE_TIMEOUT_MS,
          connectionTimeoutMs: env.TENANT_DATABASE_ACQUIRE_TIMEOUT_MS,
          pgHost: host,
          pgPort: port,
        });
      },
    },
    {
      provide: TENANT_PROVISIONER,
      inject: [CONTROL_POOL, ENV],
      useFactory: (pool: Pool, env: AppEnv) =>
        new TenantProvisioner({
          controlPool: pool,
          adminUrl: env.LOCAL_PG_ADMIN_URL ?? env.CONTROL_DATABASE_URL,
          trustedHostSuffix: env.TRUSTED_HOST_SUFFIX,
        }),
    },
  ],
  exports: [ENV, CONTROL_POOL, TENANT_REGISTRY, TENANT_CONNECTIONS, TENANT_PROVISIONER],
})
export class TenantModule implements OnModuleDestroy {
  constructor(
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.connections.closeAll().catch(() => undefined);
    await this.controlPool.end().catch(() => undefined);
  }
}
