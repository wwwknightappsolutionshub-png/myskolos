import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { applyMigrations } from '../migrate.js';

function loadDotEnv(): void {
  const path = resolve(process.cwd(), '../../.env');
  const alt = resolve(process.cwd(), '.env');
  const file = existsSync(path) ? path : existsSync(alt) ? alt : null;
  if (!file) return;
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

/**
 * Applies control-plane migrations to CONTROL_DATABASE_URL.
 * Uses LOCAL_PG_ADMIN_URL or CONTROL_DATABASE_URL.
 */
async function main(): Promise<void> {
  loadDotEnv();
  const url = process.env.CONTROL_DATABASE_URL;
  if (!url) throw new Error('CONTROL_DATABASE_URL required');
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    const applied = await applyMigrations(pool, 'control');
    console.log(JSON.stringify({ ok: true, applied }));
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(String(err));
  process.exit(1);
});
