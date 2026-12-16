import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createSchoolAccount } from '../school-auth.js';
import {
  actOnPlatformPaymentSetupRequest,
  getSchoolPaymentSetup,
  listPlatformPaymentSetupRequests,
  saveSchoolBankDetails,
  submitSchoolPaymentSetupRequest,
} from '../payment-setup.js';
import { upsertSchoolProfile } from '../school-setup.js';
import { TenantAccessError } from '../errors.js';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';

let env: TestEnv;

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('owner submits bank + Paystack request to tenant and control plane; teacher denied', async () => {
  const stamp = Date.now();
  const school = await env.provisioner.provision({
    displayName: `Pay School ${stamp}`,
    slug: `pay-${stamp}`,
    primaryHost: `pay-${stamp}.test.localhost`,
  });

  const admin = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `admin.pay.${stamp}@example.test`,
      password: 'Correct-Horse-Admin-99!',
      displayName: 'Admin Pay',
      roleId: 'school_admin',
    }),
  );

  const teacher = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `teacher.pay.${stamp}@example.test`,
      password: 'Correct-Horse-Teach-99!',
      displayName: 'Teacher Pay',
      roleId: 'teacher',
    }),
  );

  await env.connections.withTenantClient(school, (client) =>
    upsertSchoolProfile(client, admin.id, {
      displayName: `Pay Academy ${stamp}`,
      phone: '08012345678',
      email: `office.pay.${stamp}@example.test`,
      countryCode: 'NG',
    }),
  );

  await env.connections.withTenantClient(school, async (client) => {
    const empty = await getSchoolPaymentSetup(client, admin.id);
    assert.equal(empty.connected, false);
    assert.equal(empty.connectionLabel, 'Card payments not set up');
    await assert.rejects(
      () => getSchoolPaymentSetup(client, teacher.id),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'ROLE_REQUIRED',
    );
  });

  await env.connections.withTenantClient(school, async (client) => {
    await saveSchoolBankDetails(client, admin.id, {
      bankName: 'Zenith Bank',
      accountName: `Pay Academy ${stamp}`,
      accountNumber: '0123456789',
      showToParents: true,
    });
    const submitted = await submitSchoolPaymentSetupRequest(client, env.controlPool, admin.id, {
      tenantId: school.id,
      tenantSlug: school.slug,
      schoolName: `Pay Academy ${stamp}`,
      submittedByEmail: `admin.pay.${stamp}@example.test`,
      bankName: 'Zenith Bank',
      accountName: `Pay Academy ${stamp}`,
      accountNumber: '0123456789',
      showToParents: true,
      businessName: `Pay Academy ${stamp}`,
      requestBank: 'GTBank',
      requestAccountNumber: '0123456789',
      requestAccountName: `Pay Academy ${stamp}`,
      financeContact: 'Ada Okonkwo',
      contactEmail: `admin.pay.${stamp}@example.test`,
      contactPhone: '08123456789',
    });
    assert.equal(submitted.connected, true);
    assert.equal(submitted.connectionLabel, 'Bank request submitted. Card payments are not live.');
    await assert.rejects(
      () =>
        saveSchoolBankDetails(client, teacher.id, {
          bankName: 'Zenith Bank',
          accountName: 'Nope',
          accountNumber: '0123456789',
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'ROLE_REQUIRED',
    );
  });

  const listed = await listPlatformPaymentSetupRequests(env.controlPool);
  const mine = listed.find((r) => r.tenantId === school.id);
  assert.ok(mine);
  assert.equal(mine.status, 'submitted');
  assert.equal(mine.accountNumber, '0123456789');

  const acted = await actOnPlatformPaymentSetupRequest(env.controlPool, admin.id, mine.id, {
    status: 'acknowledged',
    operatorNotes: 'Queued for assisted setup',
  });
  assert.equal(acted.status, 'acknowledged');
});
