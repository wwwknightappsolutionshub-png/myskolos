/**
 * Inspect academic years / class_groups duplication for local school tenants.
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

async function inspectTenant(label: string, url: string) {
  const pool = new pg.Pool({ connectionString: url });
  try {
    const years = await pool.query(
      `SELECT id, name, status, is_current, starts_on::text, ends_on::text
       FROM academic_years ORDER BY starts_on`,
    );
    const byYear = await pool.query(
      `SELECT y.name, y.is_current, y.status, count(c.id)::int AS classes,
              (SELECT count(*)::int FROM student_enrolments e
               JOIN class_groups cg ON cg.id = e.class_group_id
               WHERE cg.academic_year_id = y.id AND e.status = 'enrolled') AS enrolments
       FROM academic_years y
       LEFT JOIN class_groups c ON c.academic_year_id = y.id
       GROUP BY y.id, y.name, y.is_current, y.status, y.starts_on
       ORDER BY y.starts_on`,
    );
    const dups = await pool.query(
      `SELECT c.name,
              count(c.id)::int AS class_rows,
              count(DISTINCT c.academic_year_id)::int AS years,
              string_agg(y.name, ' | ' ORDER BY y.name) AS year_names
       FROM class_groups c
       JOIN academic_years y ON y.id = c.academic_year_id
       GROUP BY c.name
       HAVING count(c.id) > 1
       ORDER BY c.name`,
    );
    console.log(JSON.stringify({ tenant: label, years: years.rows, byYear: byYear.rows, dups: dups.rows }, null, 2));
  } finally {
    await pool.end();
  }
}

async function main() {
  loadDotEnv();
  const controlUrl = process.env.CONTROL_DATABASE_URL;
  if (!controlUrl) throw new Error('CONTROL_DATABASE_URL required');
  const control = new pg.Pool({ connectionString: controlUrl });
  const rows = await control.query<{
    db_name: string;
    db_role: string;
    secret_ref: string;
  }>(`SELECT db_name, db_role, secret_ref FROM tenants WHERE lifecycle_state = 'ACTIVE' ORDER BY db_name`);
  const u = new URL(controlUrl);
  for (const t of rows.rows) {
    const password = resolveSecretRef(t.secret_ref);
    const url = buildTenantDatabaseUrl({
      host: u.hostname,
      port: Number(u.port || 5432),
      database: t.db_name,
      user: t.db_role,
      password,
    });
    await inspectTenant(t.db_name, url);
  }
  await control.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
