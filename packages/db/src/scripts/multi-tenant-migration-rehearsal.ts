/**
 * OPS-02 / Phase 4 — multi-tenant school migration rehearsal (local/synthetic).
 *
 * Usage (from repo root):
 *   pnpm --filter @myskolos/db run rehearsal:migrate -- --dry-run
 *   pnpm --filter @myskolos/db run rehearsal:migrate -- --failure-threshold 1
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { applyMigrations } from '../migrate.js';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import { TenantRegistry } from '../registry.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

function loadDotEnv(): void {
  const file = join(root, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const k = t.slice(0, i);
    const v = t.slice(i + 1);
    if (!(k in process.env)) process.env[k] = v;
  }
}

function parseArgs(argv: string[]) {
  const out = { dryRun: false, help: false, failureThreshold: 1, limit: 100 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--failure-threshold') {
      out.failureThreshold = Math.max(1, Number(argv[++i] ?? 1));
    } else if (a === '--limit') {
      out.limit = Math.max(1, Number(argv[++i] ?? 100));
    }
  }
  return out;
}

async function main(): Promise<void> {
  loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      `OPS-02 multi-tenant migration rehearsal (local).
Usage: pnpm --filter @myskolos/db run rehearsal:migrate -- [--dry-run] [--failure-threshold N] [--limit N]`,
    );
    process.exit(0);
  }

  const controlUrl = process.env.CONTROL_DATABASE_URL;
  if (!controlUrl) {
    console.error('FAIL: CONTROL_DATABASE_URL missing');
    process.exit(1);
  }

  const controlPool = new pg.Pool({ connectionString: controlUrl, max: 2 });
  const startedAt = new Date().toISOString();
  const ledger: Record<string, unknown> = {
    startedAt,
    scope: 'local-synthetic-rehearsal',
    warning:
      'Not a Contabo production migration. Failure threshold stops the batch; no automatic destructive rollback.',
    failureThreshold: args.failureThreshold,
    dryRun: args.dryRun,
    tenants: [] as unknown[],
    summary: {
      attempted: 0,
      applied: 0,
      skippedAlreadyCurrent: 0,
      failed: 0,
      stoppedEarly: false,
    },
  };
  const summary = ledger.summary as {
    attempted: number;
    applied: number;
    skippedAlreadyCurrent: number;
    failed: number;
    stoppedEarly: boolean;
  };
  const tenantsOut = ledger.tenants as unknown[];

  try {
    await applyMigrations(controlPool, 'control');
    const registry = new TenantRegistry(controlPool);
    const { host, port } = parsePgUrl(controlUrl);
    const connections = new TenantConnectionManager({
      poolCacheMax: 10,
      maxPerTenant: 1,
      idleTimeoutMs: 10_000,
      connectionTimeoutMs: 5_000,
      pgHost: host,
      pgPort: port,
    });

    const listed = await controlPool.query(
      `SELECT id, slug, lifecycle_state, db_name
       FROM tenants
       WHERE lifecycle_state IN ('ACTIVE', 'MIGRATIONS_APPLIED', 'HEALTH_CHECKED', 'DOMAIN_READY')
       ORDER BY created_at ASC
       LIMIT $1`,
      [args.limit],
    );

    if (args.dryRun) {
      for (const r of listed.rows) {
        tenantsOut.push({
          tenantId: r.id,
          slug: r.slug,
          lifecycleState: r.lifecycle_state,
          planned: 'apply school migrations',
        });
      }
      summary.attempted = listed.rows.length;
      console.log(
        JSON.stringify({ ok: true, dryRun: true, tenantCount: listed.rows.length, ledger }, null, 2),
      );
      return;
    }

    let failures = 0;
    for (const row of listed.rows) {
      summary.attempted += 1;
      const tenant = await registry.getById(row.id as string);
      if (!tenant) {
        failures += 1;
        summary.failed += 1;
        tenantsOut.push({
          tenantId: row.id,
          slug: row.slug,
          status: 'FAIL',
          error: 'registry miss',
        });
        if (failures >= args.failureThreshold) {
          summary.stoppedEarly = true;
          break;
        }
        continue;
      }
      try {
        const applied = await connections.withTenantClient(tenant, async (client) =>
          applyMigrations(client, 'school'),
        );
        if (applied.length === 0) {
          summary.skippedAlreadyCurrent += 1;
          tenantsOut.push({
            tenantId: tenant.id,
            slug: tenant.slug,
            status: 'OK_CURRENT',
            applied: [],
          });
        } else {
          summary.applied += 1;
          tenantsOut.push({
            tenantId: tenant.id,
            slug: tenant.slug,
            status: 'OK_APPLIED',
            applied,
          });
        }
      } catch (err) {
        failures += 1;
        summary.failed += 1;
        tenantsOut.push({
          tenantId: tenant.id,
          slug: tenant.slug,
          status: 'FAIL',
          error: err instanceof Error ? err.message : String(err),
        });
        if (failures >= args.failureThreshold) {
          summary.stoppedEarly = true;
          break;
        }
      }
    }

    await connections.closeAll();

    ledger.finishedAt = new Date().toISOString();
    const outDir = join(root, '.data', 'migration-rehearsals');
    mkdirSync(outDir, { recursive: true });
    const stamp = startedAt.replace(/[:.]/g, '-');
    const outFile = join(outDir, `rehearsal-${stamp}.json`);
    writeFileSync(outFile, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');

    const ok = summary.failed === 0;
    const result = ok ? 'PASS' : summary.stoppedEarly ? 'PARTIAL' : 'FAIL';
    console.log(
      JSON.stringify(
        {
          ok,
          result,
          outFile,
          summary,
          forwardFix:
            'Do not auto-rollback destructive migrations. Pause batches, fix migration, re-run rehearsal, reconcile schema_migrations per tenant (docs/38).',
        },
        null,
        2,
      ),
    );
    process.exit(ok ? 0 : 2);
  } finally {
    await controlPool.end();
  }
}

main().catch((err: unknown) => {
  console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
