/**
 * Refresh control-plane tenant_usage_rollups for all ACTIVE schools (ADR-017 B4).
 * Usage: pnpm --filter @myskolos/db exec tsx src/scripts/run-tenant-usage-rollups.ts
 */
import pg from 'pg';
import { applyMigrations, runTenantUsageRollupsForAllActive } from '../index.js';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';

async function main(): Promise<void> {
  const controlUrl =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: controlUrl, max: 3 });
  await applyMigrations(pool, 'control');
  const { host, port } = parsePgUrl(controlUrl);
  const connections = new TenantConnectionManager({
    poolCacheMax: 10,
    maxPerTenant: 2,
    idleTimeoutMs: 30_000,
    connectionTimeoutMs: 10_000,
    pgHost: host,
    pgPort: port,
  });
  try {
    const { results } = await runTenantUsageRollupsForAllActive(pool, connections, {
      triggeredBy: 'cli',
    });
    const ok = results.filter((r) => r.status === 'success').length;
  console.log(`tenant usage rollups: ${ok}/${results.length} success`);
    for (const r of results.filter((x) => x.status !== 'success')) {
      console.log(`  ${r.tenantId}: ${r.status} ${r.errorCode ?? ''}`);
    }
  } finally {
    await connections.closeAll();
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});