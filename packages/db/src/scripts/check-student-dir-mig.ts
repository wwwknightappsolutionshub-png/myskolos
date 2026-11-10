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
  const controlUrl = process.env.CONTROL_DATABASE_URL!;
  const control = new pg.Pool({ connectionString: controlUrl });
  const tenants = await control.query(
    `SELECT slug, db_name, db_role, secret_ref FROM tenants WHERE lifecycle_state = 'ACTIVE'`,
  );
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
    const mig = await pool.query(
      `SELECT id FROM schema_migrations WHERE id = '024_student_directory_fields'`,
    );
    const cols = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'student_profiles'
         AND column_name IN ('gender','contact_email','address_line','custom_fields','photo_document_id')
       ORDER BY 1`,
    );
    console.log(
      `${t.slug}: mig=${mig.rowCount ? 'yes' : 'NO'} cols=${cols.rows.map((r) => r.column_name).join(',') || 'none'}`,
    );
    await pool.end();
  }
  await control.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
