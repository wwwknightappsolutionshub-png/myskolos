/**
 * Verify 022_grading_scheme is applied on ACTIVE school tenant DBs.
 * Target A / local synthetic only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { buildTenantDatabaseUrl, resolveSecretRef } from '../secrets.js';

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
  const controlUrl = process.env.CONTROL_DATABASE_URL;
  if (!controlUrl) throw new Error('CONTROL_DATABASE_URL required');
  const control = new pg.Pool({ connectionString: controlUrl });
  const tenants = await control.query<{
    id: string;
    slug: string;
    db_name: string;
    db_role: string;
    secret_ref: string;
  }>(
    `SELECT id, slug, db_name, db_role, secret_ref FROM tenants WHERE lifecycle_state = 'ACTIVE' ORDER BY slug`,
  );
  console.log(`tenants=${tenants.rowCount}`);
  const u = new URL(controlUrl);

  for (const t of tenants.rows) {
    const password = resolveSecretRef(t.secret_ref);
    const url = buildTenantDatabaseUrl({
      host: u.hostname,
      port: Number(u.port || 5432),
      database: t.db_name,
      user: t.db_role,
      password,
    });
    const pool = new pg.Pool({ connectionString: url });
    try {
      const mig = await pool.query<{ id: string }>(
        `SELECT id FROM schema_migrations WHERE id = '022_grading_scheme'`,
      );
      const tables = await pool.query<{ relname: string }>(
        `SELECT relname FROM pg_class
         WHERE relkind = 'r'
           AND relname IN ('grading_schemes', 'grading_components')
         ORDER BY relname`,
      );
      console.log(
        `${t.slug}: mig=${mig.rowCount ? 'yes' : 'NO'} tables=${
          tables.rows.map((r) => r.relname).join(',') || 'none'
        }`,
      );
    } finally {
      await pool.end();
    }
  }
  await control.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
