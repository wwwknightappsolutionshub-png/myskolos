import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { hashPassword } from '../password.js';
import {
  listPlatformMaintenanceWindows,
  upsertPlatformMaintenanceWindow,
} from '../platform-operations-health.js';
import { TenantAccessError } from '../errors.js';

test('platform maintenance windows: migration, upsert, range guard', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const mig = await pool.query(
      `SELECT id FROM schema_migrations WHERE id = '029_platform_maintenance_windows'`,
    );
    assert.equal(mig.rowCount, 1);

    const actorId = newId();
    const stamp = Date.now();
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false)`,
      [actorId, `ops.${stamp}@test.local`, await hashPassword('Ops-Test-99!')],
    );

    const starts = new Date(Date.now() + 3600_000).toISOString();
    const ends = new Date(Date.now() + 7200_000).toISOString();
    const win = await upsertPlatformMaintenanceWindow(pool, {
      actorId,
      title: `Lab window ${stamp}`,
      summary: 'Target A window',
      status: 'scheduled',
      startsAt: starts,
      endsAt: ends,
    });
    assert.equal(win.status, 'scheduled');
    const listed = await listPlatformMaintenanceWindows(pool);
    assert.ok(listed.some((w) => w.id === win.id));

    await assert.rejects(
      () =>
        upsertPlatformMaintenanceWindow(pool, {
          actorId,
          title: 'Bad range',
          startsAt: ends,
          endsAt: starts,
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'MAINTENANCE_INVALID',
    );
  } finally {
    await pool.end();
  }
});
