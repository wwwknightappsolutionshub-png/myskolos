import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestEnv, destroyTestEnv } from './test-harness.js';
import {
  getTenantUsageRollup,
  runTenantUsageRollupForTenant,
  listTenantUsageRollups,
} from '../tenant-usage-rollups.js';
import { hashPassword } from '../password.js';
import { newId } from '../migrate.js';

test('tenant usage rollup: counts from tenant DB to control plane (B4)', async () => {
  const env = await createTestEnv();
  try {
    const stamp = Date.now();
    const tenant = await env.provisioner.provision({
      displayName: `Rollup School ${stamp}`,
      slug: `rollup-${stamp}`,
      primaryHost: `rollup-${stamp}.test.localhost`,
    });
    assert.equal(tenant.lifecycleState, 'ACTIVE');

    await env.connections.withTenantClient(tenant, async (client) => {
      const teacherId = newId();
      const hash = await hashPassword('Teacher-Pass-99!');
      await client.query(
        `INSERT INTO school_accounts (id, email_normalized, password_hash, display_name, status)
         VALUES ($1, $2, $3, 'Teacher Rollup', 'active')`,
        [teacherId, `teacher.${stamp}@school.test`, hash],
      );
      await client.query(`INSERT INTO account_roles (account_id, role_id) VALUES ($1, 'teacher')`, [
        teacherId,
      ]);
    });

    const run = await runTenantUsageRollupForTenant(env.controlPool, env.connections, tenant, {
      triggeredBy: 'integration-test',
    });
    assert.equal(run.status, 'success');

    const row = await getTenantUsageRollup(env.controlPool, tenant.id);
    assert.ok(row);
    assert.ok(row.schoolAccountsActive >= 1);
    assert.ok(row.teachersCount >= 1, 'seeded teacher role');
    assert.equal(row.lastJobStatus, 'success');

    const list = await listTenantUsageRollups(env.controlPool, { q: `rollup-${stamp}` });
    assert.ok(list.rollups.some((r) => r.tenantId === tenant.id));
    assert.ok(list.fleet.activeTenants >= 1);
  } finally {
    await destroyTestEnv(env);
  }
});