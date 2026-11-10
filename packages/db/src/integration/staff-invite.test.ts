import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import { createSchoolAccount, loginSchoolAccount } from '../school-auth.js';
import { createStaffProfile, listStaffMembers } from '../staff.js';
import { consumeStaffInviteAndLogin, inviteStaffMember } from '../staff-invite.js';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';

let env: TestEnv;

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('staff invite is hashed, one-shot, tenant-local, and creates HR profile on accept', async () => {
  const stamp = Date.now();
  const schoolA = await env.provisioner.provision({
    displayName: `Invite A ${stamp}`,
    slug: `inv-a-${stamp}`,
    primaryHost: `inv-a-${stamp}.test.localhost`,
  });
  const schoolB = await env.provisioner.provision({
    displayName: `Invite B ${stamp}`,
    slug: `inv-b-${stamp}`,
    primaryHost: `inv-b-${stamp}.test.localhost`,
  });
  const password = 'Invite-Admin-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: `admin.inv.${stamp}@example.test`,
      password,
      displayName: 'Admin Invite',
      roleId: 'school_admin',
    }),
  );
  const teacherA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: `teacher.inv.${stamp}@example.test`,
      password,
      displayName: 'Teacher Invite',
      roleId: 'teacher',
    }),
  );
  await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: `admin.b.inv.${stamp}@example.test`,
      password,
      displayName: 'Admin B',
      roleId: 'school_admin',
    }),
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        inviteStaffMember(client, teacherA.id, {
          email: `n.inv.${stamp}@example.test`,
          role: 'teacher',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ROLE_REQUIRED',
  );

  const invited = await env.connections.withTenantClient(schoolA, (client) =>
    inviteStaffMember(client, adminA.id, {
      email: `ope.inv.${stamp}@example.test`,
      role: 'teacher',
      givenName: 'ope',
      familyName: 'iyanu',
      monthlySalaryNaira: 150000,
    }),
  );
  assert.ok(invited.token.length >= 32);
  assert.equal(invited.roleId, 'teacher');

  const stored = await env.connections.withTenantClient(schoolA, async (client) => {
    const tokens = await client.query(`SELECT token_hash FROM staff_invitations WHERE id = $1`, [
      invited.invitationId,
    ]);
    return tokens.rows[0]?.token_hash as string;
  });
  assert.ok(stored);
  assert.notEqual(stored, invited.token);

  const membersBefore = await env.connections.withTenantClient(schoolA, (client) =>
    listStaffMembers(client),
  );
  const pending = membersBefore.find((m) => m.email === `ope.inv.${stamp}@example.test`);
  assert.ok(pending);
  assert.equal(pending.status, 'invited');
  assert.ok(pending.staffProfileId);
  assert.equal(invited.staffProfileId, pending.staffProfileId);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        loginSchoolAccount(client, {
          email: `ope.inv.${stamp}@example.test`,
          password: 'Anything-Long-99!',
          idleMinutes: 30,
          absoluteHours: 8,
          createMfaChallenge: async () => ({ token: 'x', expiresAt: new Date() }),
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'AUTH_FAILED',
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        consumeStaffInviteAndLogin(client, {
          token: invited.token,
          newPassword: 'Teacher-Activate-99!',
          idleMinutes: 30,
          absoluteHours: 8,
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'INVITE_INVALID',
  );

  const consumed = await env.connections.withTenantClient(schoolA, (client) =>
    consumeStaffInviteAndLogin(client, {
      token: invited.token,
      newPassword: 'Teacher-Activate-99!',
      idleMinutes: 30,
      absoluteHours: 8,
    }),
  );
  assert.equal(consumed.accountId, invited.accountId);
  assert.equal(consumed.session.authLevel, 'enrollment_required');

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        consumeStaffInviteAndLogin(client, {
          token: invited.token,
          newPassword: 'Teacher-Activate-99!',
          idleMinutes: 30,
          absoluteHours: 8,
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'INVITE_INVALID',
  );

  const membersAfter = await env.connections.withTenantClient(schoolA, (client) =>
    listStaffMembers(client),
  );
  const active = membersAfter.find((m) => m.email === `ope.inv.${stamp}@example.test`);
  assert.ok(active);
  assert.equal(active.status, 'active');
  assert.ok(active.staffProfileId);
  assert.equal(active.name.toLowerCase().includes('ope'), true);

  const pay = await env.connections.withTenantClient(schoolA, (client) =>
    client.query<{ amount_kobo: string }>(
      `SELECT amount_kobo::text FROM staff_pay_items WHERE staff_id = $1 AND code = 'BASIC'`,
      [active.staffProfileId],
    ),
  );
  assert.equal(Number(pay.rows[0]?.amount_kobo), 15000000);

  const hr = await env.connections.withTenantClient(schoolA, (client) =>
    createStaffProfile(client, adminA.id, { givenName: 'Ada', familyName: 'Record' }),
  );
  const withHr = await env.connections.withTenantClient(schoolA, (client) =>
    listStaffMembers(client),
  );
  assert.ok(withHr.some((m) => m.staffProfileId === hr.id && m.status === 'hr_only'));

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        inviteStaffMember(client, adminA.id, {
          email: `ope.inv.${stamp}@example.test`,
          role: 'teacher',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'EMAIL_IN_USE',
  );
});
