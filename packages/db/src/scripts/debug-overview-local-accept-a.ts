/**
 * Local-only: surface PostgreSQL errors for School A admin overview (no credentials file).
 * Usage: node --env-file=../../.env --import tsx src/scripts/debug-overview-local-accept-a.ts
 */
import pg from 'pg';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import { TenantRegistry } from '../registry.js';
import { getSchoolAdminOverview } from '../school-dashboard.js';

const controlUrl = process.env.CONTROL_DATABASE_URL;
if (!controlUrl) {
  console.error('CONTROL_DATABASE_URL missing — pass node --env-file=…/.env');
  process.exit(2);
}
const controlPool = new pg.Pool({ connectionString: controlUrl, max: 2 });
const registry = new TenantRegistry(controlPool);
const { host, port } = parsePgUrl(controlUrl);
const connections = new TenantConnectionManager({
  poolCacheMax: 2,
  maxPerTenant: 1,
  idleTimeoutMs: 10_000,
  connectionTimeoutMs: 10_000,
  pgHost: host,
  pgPort: port,
});

async function main(): Promise<void> {
  const record = await registry.findByHost('accept-a.lab.localhost');
  if (!record) {
    console.error('tenant not found for accept-a.lab.localhost');
    process.exit(2);
  }
  try {
    await connections.withTenantClient(record, async (client) => {
      const overview = await getSchoolAdminOverview(client);
      console.log(
        JSON.stringify({
          result: 'PASS',
          behaviourConductPercent: overview.home.behaviourConductPercent,
          onTrackPercent: overview.home.onTrackPercent,
        }),
      );
    });
  } catch (err) {
    console.error(JSON.stringify({ result: 'FAIL', error: String(err) }));
    process.exit(1);
  } finally {
    await controlPool.end();
  }
}

main();