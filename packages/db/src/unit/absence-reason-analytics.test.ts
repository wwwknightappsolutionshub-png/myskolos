import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestEnv, destroyTestEnv, type TestEnv } from '../integration/test-harness.js';
import { createSchoolAccount } from '../school-auth.js';
import { absenceReasonAnalytics } from '../absence-reason-analytics.js';
import { TenantAccessError } from '../errors.js';

let env: TestEnv;
const stamp = Date.now();

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('absence-reason analytics requires school_admin (teacher denied)', async () => {
  const school = await env.provisioner.provision({
    displayName: 'Absence analytics security',
    slug: `abs-reason-sec-${stamp}`,
    primaryHost: `abs-reason-sec-${stamp}.test.localhost`,
  });
  const tenant = await env.registry.getById(school.id);
  assert.ok(tenant);

  const teacher = await env.connections.withTenantClient(tenant, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.sec@example.test',
      password: 'Teacher-Sec-99!',
      displayName: 'Teacher Sec',
      roleId: 'teacher',
    }),
  );

  await env.connections.withTenantClient(tenant, async (client) => {
    await assert.rejects(
      () => absenceReasonAnalytics(client, teacher.id, '2026-01-01', '2026-01-31'),
      (err: unknown) =>
        err instanceof TenantAccessError && err.code === 'ROLE_REQUIRED',
    );
  });
});