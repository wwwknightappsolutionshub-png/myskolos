import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { hashPassword } from '../password.js';
import {
  addPlatformSupportTicketMessage,
  createPlatformSupportTicket,
  getPlatformSupportTicket,
  listPlatformSupportFaqs,
  listPlatformSupportKbArticles,
  upsertPlatformSupportFaq,
  upsertPlatformSupportKbArticle,
} from '../platform-support-help.js';

test('control migration 027: support tickets kb faqs', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const mig = await pool.query(
      `SELECT id FROM schema_migrations WHERE id = '027_platform_support_help'`,
    );
    assert.ok((mig.rowCount ?? 0) > 0, 'migration 027 applied');

    const actorId = newId();
    const stamp = Date.now();
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false)`,
      [actorId, `help.${stamp}@test.local`, await hashPassword('Help-Test-99!')],
    );

    const tenantId = newId();
    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,'Help Tenant','ACTIVE',$3,'t_help','t_help','local')`,
      [tenantId, `help-${stamp}`, `help-${stamp}.test.local`],
    );

    const schoolAccountId = newId();
    const ticket = await createPlatformSupportTicket(pool, {
      actorId: schoolAccountId,
      actorKind: 'school',
      tenantId,
      subject: 'Cannot publish results',
      body: 'Need guidance on term lock.',
      priority: 'high',
    });
    assert.match(ticket.ticketRef, /^SUP-/);
    assert.equal(ticket.tenantId, tenantId);
    assert.ok(ticket.messages && ticket.messages.length === 1);

    await addPlatformSupportTicketMessage(pool, {
      actorId: actorId,
      actorKind: 'platform',
      ticketId: ticket.id,
      body: 'We will check your term settings.',
    });

    const loaded = await getPlatformSupportTicket(pool, {
      ticketId: ticket.id,
      includeMessages: true,
    });
    assert.equal(loaded.messages?.length, 2);

    const slug = `getting-started-${stamp}`;
    await upsertPlatformSupportKbArticle(pool, {
      actorId,
      slug,
      title: 'Getting started',
      body: 'Complete school setup checklist.',
      status: 'published',
    });
    const kb = await listPlatformSupportKbArticles(pool, {
      audience: 'school_admin',
      publishedOnly: true,
    });
    assert.ok(kb.some((a) => a.slug === slug));

    await upsertPlatformSupportFaq(pool, {
      actorId,
      question: 'How do I reset a password?',
      answer: 'Use school admin account recovery.',
      status: 'published',
    });
    const faqs = await listPlatformSupportFaqs(pool, {
      audience: 'school_admin',
      publishedOnly: true,
    });
    assert.ok(faqs.length >= 1);
  } finally {
    await pool.end();
  }
});