import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestEnv, destroyTestEnv, type TestEnv } from '../integration/test-harness.js';
import {
  assertSchoolAuthIpAllowed,
  recordSchoolAuthIpAttempt,
  MAGIC_LINK_TTL_MINUTES,
} from '../index.js';
import { TenantAccessError } from '../errors.js';

let env: TestEnv;
const stamp = Date.now();

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('auth IP rate limit blocks after repeated failures', async () => {
  const school = await env.provisioner.provision({
    displayName: 'Auth IP limit',
    slug: `auth-ip-${stamp}`,
    primaryHost: `auth-ip-${stamp}.test.localhost`,
  });
  const tenant = await env.registry.getById(school.id);
  assert.ok(tenant);

  await env.connections.withTenantClient(tenant, async (client) => {
    for (let i = 0; i < 5; i += 1) {
      await recordSchoolAuthIpAttempt(client, {
        clientIp: '203.0.113.50',
        endpoint: 'login',
        success: false,
      });
    }
    await assert.rejects(
      () =>
        assertSchoolAuthIpAllowed(client, env.controlPool, {
          clientIp: '203.0.113.50',
          endpoint: 'login',
        }),
      (err: unknown) =>
        err instanceof TenantAccessError && err.code === 'AUTH_RATE_LIMITED',
    );
  });
});

test('magic link TTL is capped at five minutes', () => {
  assert.equal(MAGIC_LINK_TTL_MINUTES, 5);
});