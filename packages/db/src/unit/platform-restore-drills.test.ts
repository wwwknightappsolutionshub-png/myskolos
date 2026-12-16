import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { hashPassword } from '../password.js';
import { TenantAccessError } from '../errors.js';
import { listRestoreDrills, recordRestoreDrill } from '../platform-control-centre.js';

test('restore drills: lab note with actor, reject production-style result', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const stamp = Date.now();
    const actorId = newId();
    const email = `drill.${stamp}@test.local`;
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false)`,
      [actorId, email, await hashPassword('Drill-Test-99!')],
    );

    const saved = await recordRestoreDrill(pool, {
      actorId,
      result: 'partial',
      rpoMinutes: 15,
      rtoMinutes: 40,
      notes: `lab note ${stamp}`,
    });
    const drills = await listRestoreDrills(pool);
    const row = drills.find((d) => d.id === saved.id);
    assert.ok(row);
    assert.equal(row.result, 'partial');
    assert.equal(row.rpoMinutes, 15);
    assert.equal(row.rtoMinutes, 40);
    assert.equal(row.actorEmail, email);

    await assert.rejects(
      () => recordRestoreDrill(pool, { actorId, result: 'production_met' }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'DRILL_RESULT_INVALID',
    );
    await assert.rejects(
      () => recordRestoreDrill(pool, { actorId, result: 'pass', rpoMinutes: -1 }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'DRILL_METRIC_INVALID',
    );
  } finally {
    await pool.end();
  }
});
