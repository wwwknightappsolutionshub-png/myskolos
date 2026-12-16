import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import {
  getPlatformSecurityTrends,
  renderPlatformSecurityTrendsCsv,
} from '../platform-security-trends.js';

test('platform security trends: daily series from control-plane tables', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    await pool.query(
      `INSERT INTO platform_auth_ip_attempts (id, client_ip, endpoint, success)
       VALUES ($1, '203.0.113.9', '/platform/auth/session', false)`,
      [newId()],
    );
    await pool.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
       VALUES ($1,'platform',null,null,'platform.security.lab','denied','{}'::jsonb)`,
      [newId()],
    );
    await pool.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
       VALUES ($1,'platform',null,null,'support_grant.request','ok','{}'::jsonb)`,
      [newId()],
    );
    await pool.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
       VALUES ($1,'platform',null,null,'support_grant.break_glass','ok','{}'::jsonb)`,
      [newId()],
    );
    await pool.query(
      `INSERT INTO platform_incidents (id, title, severity, status, summary)
       VALUES ($1,'Lab incident','medium','open','synthetic')`,
      [newId()],
    );

    const trends = await getPlatformSecurityTrends(pool, { days: 7 });
    assert.equal(trends.byDay.length, 7);
    assert.ok(trends.scopeNote.includes('Not a SIEM'));
    const today = trends.byDay[trends.byDay.length - 1];
    assert.ok(today);
    assert.ok(today.failedAuthAttempts >= 1);
    assert.ok(today.auditDenials >= 1);
    assert.ok(today.grantEvents >= 1);
    assert.ok(today.breakGlassEvents >= 1);
    assert.ok(today.incidentsOpened >= 1);
    assert.ok(trends.totals.incidentsOpenNow >= 1);
    assert.ok(trends.deniedByActionPrefix.some((p) => p.count >= 1));

    const csv = renderPlatformSecurityTrendsCsv(trends);
    assert.ok(csv.includes('failed_auth_attempts'));
    assert.ok(csv.includes(today.day));
  } finally {
    await pool.end();
  }
});
