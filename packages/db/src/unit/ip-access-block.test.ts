import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestEnv, destroyTestEnv, type TestEnv } from '../integration/test-harness.js';
import {
  assertClientIpNotBlocked,
  recordRouteProbe404,
  resetIpSecurityStateForTests,
  ROUTE_PROBE_MAX_ATTEMPTS,
} from '../ip-access-block.js';
import { TenantAccessError } from '../errors.js';

let env: TestEnv;
const probeIp = '203.0.113.99';

before(async () => {
  env = await createTestEnv();
  await resetIpSecurityStateForTests(env.controlPool, probeIp);
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('route probe blocks IP after repeated 404s', async () => {
  await resetIpSecurityStateForTests(env.controlPool, probeIp);
  for (let i = 0; i < ROUTE_PROBE_MAX_ATTEMPTS; i += 1) {
    await recordRouteProbe404(env.controlPool, {
      clientIp: probeIp,
      requestPath: `/api/v1/nonexistent-${i}`,
    });
  }
  await assert.rejects(
    () => assertClientIpNotBlocked(env.controlPool, probeIp),
    (err: unknown) =>
      err instanceof TenantAccessError && err.code === 'CLIENT_IP_BLOCKED',
  );
});