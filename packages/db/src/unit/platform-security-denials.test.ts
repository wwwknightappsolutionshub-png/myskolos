import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { recordPlatformAuthIpAttempt } from '../auth-endpoint-ip.js';
import { getPlatformSecurityDenials } from '../platform-security-denials.js';

test('platform security denials: failed attempts, grant audit, anomaly threshold', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const ip = `203.0.113.${(Date.now() % 200) + 1}`;
    for (let i = 0; i < 5; i += 1) {
      await recordPlatformAuthIpAttempt(pool, {
        clientIp: ip,
        endpoint: 'login',
        success: false,
      });
    }
    await pool.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
       VALUES ($1,'platform',null,null,'support_grant.revoke','ok','{}'::jsonb)`,
      [newId()],
    );

    const desk = await getPlatformSecurityDenials(pool);
    assert.ok(desk.failedAttempts.some((a) => a.clientIp === ip));
    assert.ok(desk.grantEvents.some((g) => g.action.startsWith('support_grant')));
    assert.ok(desk.anomalies.some((a) => a.clientIp === ip && a.failures >= 5));
    assert.ok(desk.scopeNote.includes('Not a SIEM'));
  } finally {
    await pool.end();
  }
});
