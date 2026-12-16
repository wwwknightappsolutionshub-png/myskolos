import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { assignTenantEntitlement, upsertPlan } from '../platform-control-centre.js';
import { getPlatformMrrDashboard } from '../platform-mrr.js';
import { hashPassword } from '../password.js';

test('platform MRR dashboard from active entitlements', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const actorId = newId();
    const stamp = Date.now();
    const passwordHash = await hashPassword('Mrr-Test-99!');
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false)`,
      [actorId, `mrr.actor.${stamp}@test.local`, passwordHash],
    );

    const tenantId = newId();
    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,'MRR School','ACTIVE',$3,'t_mrr','t_mrr','local')`,
      [tenantId, `mrr-${stamp}`, `mrr-${stamp}.test.local`],
    );

    const plan = await upsertPlan(pool, {
      actorId,
      code: `mrr-plan-${stamp}`,
      name: 'MRR Plan',
      monthlyPriceMinor: 50_000,
      annualPriceMinor: 500_000,
      currency: 'NGN',
      active: true,
    });

    await assignTenantEntitlement(pool, {
      actorId,
      tenantId,
      planId: plan.id,
    });

    const dash = await getPlatformMrrDashboard(pool);
    assert.ok(dash.mrrMinor >= 50_000);
    assert.ok(dash.byPlan.some((p) => p.planCode === plan.code && p.mrrMinor === 50_000));
    assert.equal(dash.currency, 'NGN');
    assert.ok(dash.activeSubscribers >= 1);
  } finally {
    await pool.end();
  }
});