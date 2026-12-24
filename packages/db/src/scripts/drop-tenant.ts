/**
 * Full tenant teardown (school DB + role + control-plane row).
 */
import pg from 'pg';
import { dropTenantFull } from '../drop-tenant.js';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';

function parseArgs(argv: string[]): { host?: string; slug?: string } {
  const out: { host?: string; slug?: string } = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--host' && value) {
      out.host = value;
      i += 1;
    } else if (flag === '--slug' && value) {
      out.slug = value;
      i += 1;
    }
  }
  return out;
}

async function main(): Promise<void> {
  if (process.env.DROP_TENANT_ACK !== 'I_CONFIRM_DROP_SYNTHETIC_TENANT') {
    console.error('Refusing: set DROP_TENANT_ACK=I_CONFIRM_DROP_SYNTHETIC_TENANT');
    process.exit(1);
  }
  const args = parseArgs(process.argv.slice(2));
  if (!args.host && !args.slug) {
    console.error('Provide --host <primary_host> or --slug <slug>');
    process.exit(1);
  }

  const controlUrl = process.env.CONTROL_DATABASE_URL;
  const adminUrl = process.env.LOCAL_PG_ADMIN_URL;
  if (!controlUrl || !adminUrl) {
    console.error('CONTROL_DATABASE_URL and LOCAL_PG_ADMIN_URL required');
    process.exit(1);
  }

  const allowHosts = process.env.DROP_TENANT_ALLOW_HOST_PATTERN
    ? new RegExp(process.env.DROP_TENANT_ALLOW_HOST_PATTERN, 'i')
    : /^(demo-b\.|local-accept-b\.)/;
  const allowSlugs = process.env.DROP_TENANT_ALLOW_SLUG_PATTERN
    ? new RegExp(process.env.DROP_TENANT_ALLOW_SLUG_PATTERN, 'i')
    : /^local-accept-b$/;

  const controlPool = new pg.Pool({ connectionString: controlUrl, max: 3 });
  const { host, port } = parsePgUrl(controlUrl);
  const connections = new TenantConnectionManager({
    poolCacheMax: 5,
    maxPerTenant: 1,
    idleTimeoutMs: 5_000,
    connectionTimeoutMs: 5_000,
    pgHost: host,
    pgPort: port,
  });

  try {
    const result = await dropTenantFull({
      controlPool,
      adminUrl,
      connections,
      target: args.host ? { host: args.host } : { slug: args.slug! },
      allowHosts,
      allowSlugs,
    });
    console.log(JSON.stringify({ ok: true, dropped: result }));
  } finally {
    await connections.closeAll();
    await controlPool.end();
  }
}

main().catch((err: unknown) => {
  console.error('drop-tenant FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});