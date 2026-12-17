import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { activateMfaForTests } from '../mfa.js';
import { createSchoolAccount, loginSchoolAccount } from '../school-auth.js';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';

const TEST_ENCRYPTION_KEY = 'local-test-encryption-key-32b';

let env: TestEnv;

before(async () => {
  process.env.APP_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

const loginOpts = {
  idleMinutes: 30,
  absoluteHours: 8,
  createMfaChallenge: async () => ({
    token: 'test-mfa-challenge',
    expiresAt: new Date(Date.now() + 60_000),
  }),
};

test('student password login issues full session without TOTP; teacher still MFA-gated', async () => {
  const stamp = Date.now();
  const school = await env.provisioner.provision({
    displayName: `MFA policy ${stamp}`,
    slug: `mfa-pol-${stamp}`,
    primaryHost: `mfa-pol-${stamp}.test.localhost`,
  });
  const password = 'Policy-Test-99!';

  await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `pupil.${stamp}@example.test`,
      password,
      displayName: 'Pupil',
      roleId: 'student',
    }),
  );

  const teacher = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `staff.${stamp}@example.test`,
      password,
      displayName: 'Staff',
      roleId: 'teacher',
    }),
  );

  await env.connections.withTenantClient(school, (client) =>
    activateMfaForTests(client, {
      accountId: teacher.id,
      encryptionKey: TEST_ENCRYPTION_KEY,
      emailLabel: `staff.${stamp}@example.test`,
    }),
  );

  const pupilLogin = await env.connections.withTenantClient(school, (client) =>
    loginSchoolAccount(client, {
      email: `pupil.${stamp}@example.test`,
      password,
      ...loginOpts,
    }),
  );
  assert.equal(pupilLogin.kind, 'full');
  assert.equal(pupilLogin.session.authLevel, 'full');

  const staffNoMfa = await env.connections.withTenantClient(school, (client) =>
    loginSchoolAccount(client, {
      email: `staff.${stamp}@example.test`,
      password,
      ...loginOpts,
    }),
  );
  assert.equal(staffNoMfa.kind, 'mfa_required');
});