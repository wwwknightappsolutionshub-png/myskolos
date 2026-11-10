import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from 'pg';

const here = dirname(fileURLToPath(import.meta.url));

function migrationsDir(kind: 'control' | 'school'): string {
  const candidates = [
    join(here, 'migrations', kind),
    join(here, '..', 'migrations', kind),
    join(here, '..', 'src', 'migrations', kind),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  throw new Error(`Migrations directory not found for ${kind}`);
}

function checksum(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function isPool(client: Pool | PoolClient): client is Pool {
  return typeof (client as Pool).connect === 'function' && typeof (client as PoolClient).release !== 'function';
}

export async function applyMigrations(
  client: Pool | PoolClient,
  kind: 'control' | 'school',
): Promise<string[]> {
  // A pool hands out a different connection for every query. BEGIN and the migration
  // would then be different sessions, and a later failure would not undo earlier statements.
  if (isPool(client)) {
    const reserved = await client.connect();
    try {
      return await applyMigrationsOnClient(reserved, kind);
    } finally {
      reserved.release();
    }
  }
  return applyMigrationsOnClient(client, kind);
}

async function applyMigrationsOnClient(
  client: PoolClient,
  kind: 'control' | 'school',
): Promise<string[]> {
  const dir = migrationsDir(kind);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const applied: string[] = [];
  for (const file of files) {
    const id = file.replace(/\.sql$/, '');
    const sql = readFileSync(join(dir, file), 'utf8');
    const sum = checksum(sql);
    const existing = await client.query<{ checksum: string }>(
      'SELECT checksum FROM schema_migrations WHERE id = $1',
      [id],
    );
    if (existing.rowCount && existing.rows[0]) {
      if (existing.rows[0].checksum !== sum) {
        throw new Error(`Migration checksum mismatch for ${id}`);
      }
      continue;
    }
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)', [id, sum]);
      await client.query('COMMIT');
      applied.push(id);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
  }
  return applied;
}

export function newId(): string {
  return randomUUID();
}
