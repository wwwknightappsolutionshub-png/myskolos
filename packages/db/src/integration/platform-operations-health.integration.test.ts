import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestEnv, destroyTestEnv } from './test-harness.js';
import { getPlatformOperationsHealth } from '../platform-operations-health.js';

test('platform operations health: probes tenant DB without reading school rows', async () => {
  const env = await createTestEnv();
  try {
    const stamp = Date.now();
    const tenant = await env.provisioner.provision({
      displayName: `Ops Health ${stamp}`,
      slug: `ops-h-${stamp}`,
      primaryHost: `ops-h-${stamp}.test.localhost`,
    });
    const health = await getPlatformOperationsHealth(env.controlPool, env.connections, {
      maxTenants: 20,
    });
    assert.equal(health.controlPlane.reachable, true);
    assert.ok(health.databases.tenantsScanned >= 1);
    assert.ok(health.databases.samples.some((s) => s.tenantId === tenant.id && s.reachable));
    assert.equal(typeof health.workers.heartbeat.state, 'string');
    assert.ok(health.scopeNote.includes('SELECT 1'));
  } finally {
    await destroyTestEnv(env);
  }
});
