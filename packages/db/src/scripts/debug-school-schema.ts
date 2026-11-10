import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import pg from 'pg';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import type { TenantRecord } from '../registry.js';
import { issueFullSession } from '../school-auth.js';

function loadDotEnv(): void {
  for (const file of [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i);
      if (!(k in process.env)) process.env[k] = t.slice(i + 1);
    }
  }
}

async function main() {
  loadDotEnv();
  const credPath = join(
    process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'),
    'MySkolOS',
    'local-acceptance',
    'credentials.json',
  );
  const creds = JSON.parse(readFileSync(credPath, 'utf8')) as {
    accounts: { schoolAAdmin: { email: string; tenantId: string } };
  };
  const control = new pg.Pool({ connectionString: process.env.CONTROL_DATABASE_URL });
  const row = (
    await control.query(
      `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
       FROM tenants WHERE id = $1`,
      [creds.accounts.schoolAAdmin.tenantId],
    )
  ).rows[0];
  const { host, port } = parsePgUrl(process.env.CONTROL_DATABASE_URL!);
  const connections = new TenantConnectionManager({
    poolCacheMax: 2,
    maxPerTenant: 1,
    idleTimeoutMs: 5000,
    connectionTimeoutMs: 5000,
    pgHost: host,
    pgPort: port,
  });
  const tenant: TenantRecord = {
    id: row.id,
    slug: row.slug,
    displayName: row.display_name,
    lifecycleState: row.lifecycle_state,
    primaryHost: row.primary_host,
    dbName: row.db_name,
    dbRole: row.db_role,
    secretRef: row.secret_ref,
    schemaVersion: row.schema_version,
  };

  const out = await connections.withTenantClient(tenant, async (c) => {
    const col = await c.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'school_accounts' AND column_name = 'first_login_at'`,
    );
    const mig = await c.query(`SELECT id FROM schema_migrations ORDER BY id`);
    const email = creds.accounts.schoolAAdmin.email.trim().toLowerCase();
    const acc = await c.query<{ id: string }>(
      `SELECT id FROM school_accounts WHERE email_normalized = $1`,
      [email],
    );
    let sessionResult: unknown = null;
    try {
      sessionResult = await issueFullSession(c, {
        accountId: acc.rows[0]!.id,
        idleMinutes: 30,
        absoluteHours: 8,
      });
      sessionResult = { ok: true, sessionId: (sessionResult as { sessionId: string }).sessionId };
    } catch (err) {
      sessionResult = {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        code: (err as { code?: string }).code,
      };
    }
    return {
      hasFirstLoginAt: (col.rowCount ?? 0) > 0,
      migrations: mig.rows.map((r) => r.id),
      sessionResult,
    };
  });
  console.log(JSON.stringify(out, null, 2));
  await connections.closeAll();
  await control.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
