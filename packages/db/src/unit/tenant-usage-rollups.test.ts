import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { getPlatformSchoolUsersFleet } from '../tenant-usage-rollups.js';

test('control migration 025: tenant_usage_rollups and job history', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const u = new URL(url);
  assert.ok(['127.0.0.1', 'localhost'].includes(u.hostname));

  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const mig = await pool.query(`SELECT id FROM schema_migrations WHERE id = '025_tenant_usage_rollups'`);
    assert.ok((mig.rowCount ?? 0) > 0, 'migration 025 applied');

    const stamp = Date.now();
    const tenantId = newId();
    const slug = `rollup-u-${stamp}`;
    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,'Rollup Unit','ACTIVE',$3,$4,$4,'local')`,
      [tenantId, slug, `${slug}.test.local`, `t_${slug.replace(/-/g, '_')}`],
    );

    const jobId = newId();
    await pool.query(
      `INSERT INTO tenant_usage_rollups (
         tenant_id, students_count, teachers_count, guardians_count, staff_count,
         school_accounts_active, last_refreshed_at, last_job_status, rollup_version
       ) VALUES ($1, 10, 2, 15, 3, 25, now(), 'success', 'v1')`,
      [tenantId],
    );
    await pool.query(
      `INSERT INTO tenant_usage_rollup_jobs (
         id, tenant_id, status, finished_at, rollup_version, students_count, teachers_count,
         guardians_count, staff_count, triggered_by
       ) VALUES ($1,$2,'success',now(),'v1',10,2,15,3,'unit-test')`,
      [jobId, tenantId],
    );

    const row = await pool.query<{ students_count: number; last_job_status: string }>(
      'SELECT students_count, last_job_status FROM tenant_usage_rollups WHERE tenant_id = $1',
      [tenantId],
    );
    assert.equal(row.rowCount, 1);
    assert.equal(row.rows[0]!.students_count, 10);
    assert.equal(row.rows[0]!.last_job_status, 'success');

    const fleetView = await getPlatformSchoolUsersFleet(pool, { limit: 50 });
    assert.ok(Array.isArray(fleetView.rollups));
    assert.ok(typeof fleetView.fleet.activeTenants === 'number');
    assert.ok(fleetView.rollups.some((r) => r.tenantId === tenantId));
  } finally {
    await pool.end();
  }
});