import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { listSchoolAuditEvents } from '../school-audit.js';

test('school audit stores a real address, keeps old rows, and hides the address from other roles', async () => {
  const adminUrl =
    process.env.LOCAL_PG_ADMIN_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
  const stamp = Date.now();
  const dbA = `myskolos_audit_ip_a_${stamp}`;
  const dbB = `myskolos_audit_ip_b_${stamp}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${dbA}`);
    await admin.query(`CREATE DATABASE ${dbB}`);
  } finally {
    await admin.end();
  }

  const urlFor = (name: string) => adminUrl.replace(/\/[^/]+$/, `/${name}`);
  const poolA = new pg.Pool({ connectionString: urlFor(dbA), max: 2 });
  const poolB = new pg.Pool({ connectionString: urlFor(dbB), max: 1 });
  try {
    await applyMigrations(poolA, 'school');
    await applyMigrations(poolB, 'school');
    const adminId = newId();
    const teacherId = newId();
    const client = await poolA.connect();
    try {
      const parentId = newId();
      const studentId = newId();
      const bursarId = newId();
      await client.query(
        `INSERT INTO school_accounts (id, email_normalized, password_hash, display_name)
         VALUES ($1, 'admin@audit.test', 'hash', 'School Admin'),
                ($2, 'teacher@audit.test', 'hash', 'Class Teacher'),
                ($3, 'parent@audit.test', 'hash', 'Parent'),
                ($4, 'student@audit.test', 'hash', 'Student'),
                ($5, 'bursar@audit.test', 'hash', 'Bursar')`,
        [adminId, teacherId, parentId, studentId, bursarId],
      );
      await client.query(
        `INSERT INTO account_roles (account_id, role_id)
         VALUES ($1, 'school_admin'), ($2, 'teacher'), ($3, 'parent'), ($4, 'student'), ($5, 'bursar')`,
        [adminId, teacherId, parentId, studentId, bursarId],
      );
      const oldId = newId();
      await client.query(`SELECT set_config('myskolos.client_ip', '', false)`);
      await client.query(
        `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
         VALUES ($1, $2, 'legacy.action', 'school', $2, 'Recorded before IP capture')`,
        [oldId, adminId],
      );
      await client.query(`SELECT set_config('myskolos.client_ip', '203.0.113.10', false)`);
      await client.query(
        `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary, client_ip)
         VALUES ($1, $2, 'spoof.attempt', 'school', $2, 'Client tried to set the address', '198.51.100.77')`,
        [newId(), adminId],
      );
      await client.query(`SELECT set_config('myskolos.client_ip', '2001:db8::20', false)`);
      await client.query(
        `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
         VALUES ($1, $2, 'ipv6.action', 'school', $2, 'IPv6 request')`,
        [newId(), adminId],
      );
      await client.query(`SELECT set_config('myskolos.client_ip', 'not-an-ip', false)`);
      await client.query(
        `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
         VALUES ($1, $2, 'invalid.action', 'school', $2, 'Invalid address')`,
        [newId(), adminId],
      );

      const stored = await client.query(
        `SELECT action, host(client_ip) AS client_ip FROM school_audit_events ORDER BY occurred_at ASC`,
      );
      const byAction = new Map(stored.rows.map((row) => [String(row.action), row.client_ip]));
      assert.equal(byAction.get('legacy.action'), null);
      assert.equal(byAction.get('spoof.attempt'), '203.0.113.10');
      assert.equal(byAction.get('ipv6.action'), '2001:db8::20');
      assert.equal(byAction.get('invalid.action'), null);

      for (const accountId of [teacherId, parentId, studentId, bursarId]) {
        await assert.rejects(
          () => listSchoolAuditEvents(client, accountId),
          (err: unknown) =>
            err instanceof Error &&
            err.message === 'school_admin required' &&
            !err.message.includes('203.0.113.10') &&
            !err.message.includes('2001:db8'),
        );
      }
      const page = await listSchoolAuditEvents(client, adminId, { limit: 50, offset: 0 });
      assert.equal(page.events.length, 4);
      assert.ok(page.events.some((event) => event.clientIp === '203.0.113.10'));
      assert.ok(page.events.some((event) => event.clientIp === null));
    } finally {
      client.release();
    }

    const other = await poolB.connect();
    try {
      const outsider = newId();
      await other.query(
        `INSERT INTO school_accounts (id, email_normalized, password_hash, display_name)
         VALUES ($1, 'admin@other.test', 'hash', 'Other Admin')`,
        [outsider],
      );
      await other.query(`INSERT INTO account_roles (account_id, role_id) VALUES ($1, 'school_admin')`, [
        outsider,
      ]);
      const foreign = await listSchoolAuditEvents(other, outsider);
      assert.equal(foreign.events.length, 0);
    } finally {
      other.release();
    }
  } finally {
    await poolA.end();
    await poolB.end();
    const cleanup = new pg.Client({ connectionString: adminUrl });
    await cleanup.connect();
    try {
      await cleanup.query(`DROP DATABASE IF EXISTS ${dbA} WITH (FORCE)`);
      await cleanup.query(`DROP DATABASE IF EXISTS ${dbB} WITH (FORCE)`);
    } finally {
      await cleanup.end();
    }
  }
});
