import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { listPlatformSchoolsRegistry } from '../platform-schools-registry.js';

test('platform schools registry includes B4 usage fields', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const stamp = Date.now();
    const tenantId = newId();
    const slug = `reg-b4-${stamp}`;
    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,'Registry B4 Test','ACTIVE',$3,'t_reg','t_reg','local')`,
      [tenantId, slug, `${slug}.test.local`],
    );
    await pool.query(
      `INSERT INTO tenant_usage_rollups (
        tenant_id, students_count, school_accounts_active, last_job_status, rollup_version, updated_at
      ) VALUES ($1, 3, 7, 'success', 'v1', now())`,
      [tenantId],
    );

    const { schools, fleet } = await listPlatformSchoolsRegistry(pool, { q: slug });
    const row = schools.find((s) => s.id === tenantId);
    assert.ok(row);
    assert.equal(row.usage.studentsCount, 3);
    assert.equal(row.usage.schoolAccountsActive, 7);
    assert.ok(typeof fleet.activeTenants === 'number');
  } finally {
    await pool.end();
  }
});