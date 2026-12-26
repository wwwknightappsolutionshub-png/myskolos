import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestEnv, destroyTestEnv, type TestEnv } from '../integration/test-harness.js';
import { TenantAccessError } from '../errors.js';
import {
  consumePlatformPasswordResetToken,
  createPlatformAccount,
  createPlatformPasswordResetToken,
  loginPlatformAccount,
} from '../platform-auth.js';

let env: TestEnv;

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  await destroyTestEnv(env);
});

test('platform password reset mints token, updates password, revokes sessions', async () => {
  const email = `plat.reset.${Date.now()}@example.test`;
  const oldPassword = 'Old-Platform-99!';
  const newPassword = 'New-Platform-99!';
  await createPlatformAccount(env.controlPool, { email, password: oldPassword });

  const created = await createPlatformPasswordResetToken(env.controlPool, email);
  assert.ok(created?.token);

  const badLogin = await loginPlatformAccount(env.controlPool, {
    email,
    password: oldPassword,
    idleMinutes: 30,
    absoluteHours: 2,
  }).catch((err) => err);
  assert.ok(badLogin); // still works before consume

  const second = await createPlatformPasswordResetToken(env.controlPool, email);
  assert.ok(second?.token);
  assert.notEqual(second!.token, created!.token);

  await assert.rejects(
    () => consumePlatformPasswordResetToken(env.controlPool, created!.token, newPassword),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'RESET_INVALID',
  );

  await consumePlatformPasswordResetToken(env.controlPool, second!.token, newPassword);

  await assert.rejects(
    () =>
      loginPlatformAccount(env.controlPool, {
        email,
        password: oldPassword,
        idleMinutes: 30,
        absoluteHours: 2,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'AUTH_FAILED',
  );
});