import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { getPlatformUsageReport, renderPlatformUsageReportCsv } from '../platform-usage-report.js';

test('platform usage report: csv contains aggregates only', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const stamp = Date.now();
    const tenantId = newId();
    const slug = `rpt-usage-${stamp}`;
    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,'Usage Report School','ACTIVE',$3,'t_ru','t_ru','local')`,
      [tenantId, slug, `${slug}.test.local`],
    );
    await pool.query(
      `INSERT INTO tenant_usage_rollups (
        tenant_id, students_count, school_accounts_active, last_job_status, rollup_version, updated_at
      ) VALUES ($1, 12, 8, 'success', 'v1', now())`,
      [tenantId],
    );

    const report = await getPlatformUsageReport(pool, { q: slug });
    const row = report.schools.find((s) => s.id === tenantId);
    assert.ok(row);
    assert.equal(row.studentsCount, 12);

    const csv = renderPlatformUsageReportCsv(report);
    assert.ok(csv.includes('students'));
    assert.ok(csv.includes(slug));
    assert.ok(!csv.includes('@')); // no email column in B4 export
  } finally {
    await pool.end();
  }
});