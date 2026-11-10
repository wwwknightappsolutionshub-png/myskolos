import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { applyMigrations } from '../migrate.js';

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
  const url = process.env.CONTROL_DATABASE_URL;
  if (!url) throw new Error('CONTROL_DATABASE_URL required');
  const pool = new pg.Pool({ connectionString: url });
  const applied = await applyMigrations(pool, 'control');
  console.log(`control: ${applied.length ? applied.join(', ') : 'up to date'}`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
