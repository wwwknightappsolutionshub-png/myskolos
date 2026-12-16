import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { hashPassword } from '../password.js';
import {
  queryPlatformAdminAuditHistory,
  renderPlatformAdminAuditCsv,
} from '../platform-admin-audit.js';

test('platform admin audit: filter, paginate, redact secrets, csv', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const actorId = newId();
    const stamp = Date.now();
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false)`,
      [actorId, `audit.${stamp}@test.local`, await hashPassword('Audit-Test-99!')],
    );
    const eventId = newId();
    await pool.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
       VALUES ($1,'platform',$2,null,'platform.admin_audit.lab','success',$3::jsonb)`,
      [
        eventId,
        actorId,
        JSON.stringify({ note: 'ok', signingSecret: 'must-not-leak', nested: { token: 'abc' } }),
      ],
    );

    const page = await queryPlatformAdminAuditHistory(pool, {
      actionPrefix: 'platform.admin_audit.lab',
      actorId,
      outcome: 'success',
      limit: 10,
      offset: 0,
    });
    assert.ok(page.total >= 1);
    const hit = page.events.find((e) => e.id === eventId);
    assert.ok(hit);
    assert.equal(hit.meta.note, 'ok');
    assert.equal(hit.meta.signingSecret, '[redacted]');
    assert.equal((hit.meta.nested as { token: string }).token, '[redacted]');

    const csv = renderPlatformAdminAuditCsv(page);
    assert.ok(csv.includes('action'));
    assert.ok(!csv.includes('must-not-leak'));
  } finally {
    await pool.end();
  }
});
