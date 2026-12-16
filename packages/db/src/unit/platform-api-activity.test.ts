import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { getPlatformApiActivityTrends } from '../platform-api-activity.js';

test('platform API activity trends: 7-day series and audit prefixes', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    await pool.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
       VALUES ($1,'platform',null,null,'platform.api_activity.lab','ok','{}'::jsonb)`,
      [newId()],
    );
    const trends = await getPlatformApiActivityTrends(pool, { days: 7 });
    assert.equal(trends.byDay.length, 7);
    assert.ok(trends.scopeNote.includes('Not HTTP'));
    assert.ok(trends.byAuditPrefix.some((p) => p.prefix === 'platform' || p.count >= 1));
    const today = trends.byDay[trends.byDay.length - 1];
    assert.ok(today);
    assert.ok(today.auditEvents >= 1);
  } finally {
    await pool.end();
  }
});
