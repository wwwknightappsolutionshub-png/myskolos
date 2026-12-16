import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import {
  getPlatformLifecycleReport,
  renderPlatformLifecycleReportCsv,
} from '../platform-lifecycle-report.js';

test('platform lifecycle report: csv has hosts and states, not credentials', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const stamp = Date.now();
    const tenantId = newId();
    const slug = `rpt-life-${stamp}`;
    const host = `${slug}.test.local`;
    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,'Lifecycle Report School','SUSPENDED',$3,$4,$5,'secret-must-not-export')`,
      [tenantId, slug, host, `t_life_${stamp}`, `t_life_role_${stamp}`],
    );

    const report = await getPlatformLifecycleReport(pool, { q: slug });
    const row = report.schools.find((s) => s.id === tenantId);
    assert.ok(row);
    assert.equal(row.lifecycleState, 'SUSPENDED');
    assert.equal(row.primaryHost, host);
    assert.ok(report.byState.some((s) => s.lifecycleState === 'SUSPENDED' && s.count >= 1));

    const csv = renderPlatformLifecycleReportCsv(report);
    assert.ok(csv.includes(slug));
    assert.ok(csv.includes('lifecycle_state'));
    assert.ok(csv.includes(host));
    assert.ok(!csv.includes('secret-must-not-export'));
    assert.ok(!csv.includes('t_life_role'));
    assert.ok(!csv.includes('db_name'));
    assert.ok(!csv.includes('secret_ref'));
  } finally {
    await pool.end();
  }
});
