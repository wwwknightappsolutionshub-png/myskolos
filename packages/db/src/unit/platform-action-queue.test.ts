import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { hashPassword } from '../password.js';
import { createPlatformSupportTicket } from '../platform-support-help.js';
import { getPlatformActionQueue, renderPlatformActionQueueCsv } from '../platform-action-queue.js';

test('platform action queue: open work only, no credentials', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const stamp = Date.now();
    const actorId = newId();
    const email = `queue.${stamp}@test.local`;
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false)`,
      [actorId, email, await hashPassword('Queue-Test-99!')],
    );

    const tenantId = newId();
    const slug = `queue-${stamp}`;
    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,'Queue Gate School','FAILED_RETRYABLE',$3,$4,$5,'secret-must-not-queue')`,
      [tenantId, slug, `${slug}.test.local`, `t_q_${stamp}`, `r_q_${stamp}`],
    );

    const incidentId = newId();
    await pool.query(
      `INSERT INTO platform_incidents (id, title, severity, status, owner_label, summary, opened_by_platform_account_id)
       VALUES ($1,$2,'high','open','Ops desk','synthetic',$3)`,
      [incidentId, `Queue incident ${stamp}`, actorId],
    );
    await pool.query(
      `INSERT INTO platform_incidents (id, title, severity, status, summary)
       VALUES ($1,'Closed noise','low','closed','ignore')`,
      [newId()],
    );

    const grantId = newId();
    await pool.query(
      `INSERT INTO support_grants (
         id, tenant_id, requester_platform_account_id, purpose, ticket_ref, scope_json,
         status, starts_at, expires_at, break_glass
       ) VALUES ($1,$2,$3,'Need a look','T-1','{}'::jsonb,'pending', now(), now() + interval '30 minutes', false)`,
      [grantId, tenantId, actorId],
    );

    const ticket = await createPlatformSupportTicket(pool, {
      actorId,
      actorKind: 'platform',
      tenantId,
      subject: `Queue ticket ${stamp}`,
      body: 'Synthetic ticket body',
      priority: 'urgent',
    });

    const queue = await getPlatformActionQueue(pool, { limit: 200 });
    assert.ok(queue.items.some((i) => i.id === incidentId && i.kind === 'incident'));
    assert.ok(!queue.items.some((i) => i.title === 'Closed noise'));
    assert.ok(queue.items.some((i) => i.id === grantId && i.kind === 'grant' && i.owner === email));
    assert.ok(queue.items.some((i) => i.id === ticket.id && i.severity === 'critical'));
    assert.ok(
      queue.items.some((i) => i.id === tenantId && i.kind === 'tenant_gate' && i.status === 'FAILED_RETRYABLE'),
    );
    assert.ok(queue.counts.incident >= 1);
    assert.ok(queue.scopeNote.includes('not pupil'));

    const csv = renderPlatformActionQueueCsv(queue);
    assert.ok(csv.includes(`Queue incident ${stamp}`));
    assert.ok(!csv.includes('secret-must-not-queue'));
    assert.ok(!csv.includes('Synthetic ticket body'));
  } finally {
    await pool.end();
  }
});
