/**
 * Apply pending school migrations to every ACTIVE tenant DB (local lab helper).
 * Run from repo root with CONTROL_DATABASE_URL set (or root .env loaded by caller).
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { applyMigrations } from '../migrate.js';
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
  const rows = await control.query<{
    id: string;
    db_name: string;
    db_role: string;
    secret_ref: string;
  }>(`SELECT id, db_name, db_role, secret_ref FROM tenants WHERE lifecycle_state = 'ACTIVE'`);
  const u = new URL(controlUrl);
  for (const t of rows.rows) {
    let password: string;
    try {
      password = resolveSecretRef(t.secret_ref);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`${t.db_name}: skipped (secret_ref: ${msg})`);
      continue;
    }
    const url = buildTenantDatabaseUrl({
      host: u.hostname,
      port: Number(u.port || 5432),
      database: t.db_name,
      user: t.db_role,
      password,
    });
    const pool = new pg.Pool({ connectionString: url });
    const applied = await applyMigrations(pool, 'school');
    console.log(`${t.db_name}: ${applied.length ? applied.join(', ') : 'up to date'}`);
    await pool.end();
  }
  await control.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
