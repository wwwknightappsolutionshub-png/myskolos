import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import { TEST_ORIGIN, disableSchoolQuietHours, loginSession, postUnsafe, postWithSession } from './http-helpers.js';

function loadDotEnv(): void {
  const candidates = [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i);
      const v = t.slice(i + 1);
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

let app: INestApplication;
let env: TestEnv;
let hostA: string;
let hostB: string;
const stamp = Date.now();
const password = 'Payroll-E2E-99!';
const adminEmail = `admin.pay.${stamp}@example.test`;
const bursarEmail = `bursar.pay.${stamp}@example.test`;
const teacherEmail = `teacher.pay.${stamp}@example.test`;
const adminBEmail = `admin.b.pay.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  process.env.FILE_SCANNER = 'test_fixture';
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Payroll E2E A',
    slug: `pay-a-${stamp}`,
    primaryHost: `pay-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Payroll E2E B',
    slug: `pay-b-${stamp}`,
    primaryHost: `pay-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();

  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Payroll Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Payroll Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: bursarEmail,
      password,
      displayName: 'Payroll Bursar',
      roleId: 'bursar',
    });
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Payroll Teacher',
      roleId: 'teacher',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('payroll entries: finance pending, admin auto-approve, staff scoped, tenant isolation', async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const bursar = await loginSession(app, hostA, { email: bursarEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
  await disableSchoolQuietHours(app, hostA, admin);

  const staffOne = await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Ada', familyName: `Pay${stamp}`, jobTitle: 'Teacher' },
    admin,
    201,
  );
  const staffId = staffOne.body.staff.id as string;
  const staffTwo = await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Bisi', familyName: `Pay${stamp}`, jobTitle: 'Clerk' },
    admin,
    201,
  );
  const staffTwoId = staffTwo.body.staff.id as string;

  const suggest = await request(app.getHttpServer())
    .get(`/api/v1/payroll/staff?q=Ada`)
    .set('Host', hostA)
    .set('Cookie', bursar.cookies)
    .expect(200);
  assert.ok(
    (suggest.body.staff as Array<{ id: string; name: string }>).some((s) => s.id === staffId),
  );

  const teacherSuggest = await request(app.getHttpServer())
    .get(`/api/v1/payroll/staff?q=Ada`)
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(403);

  void teacherSuggest;

  const pending = await postWithSession(
    app,
    hostA,
    '/api/v1/payroll/entries',
    {
      periodMonth: '2026-11',
      staffId,
      grossKobo: 5000000,
      deductions: [{ amountKobo: 100000, description: 'Staff loan repayment' }],
      comments: 'November run',
    },
    bursar,
    201,
  );
  assert.equal(pending.body.entry.status, 'pending_approval');
  assert.equal(pending.body.notifications.inApp, 1);
  assert.ok(Array.isArray(pending.body.notifications.email));
  const entryId = pending.body.entry.id as string;
  const runId = pending.body.entry.payrollRunId as string;
  const runView = await request(app.getHttpServer())
    .get(`/api/v1/payroll/runs/${runId}`)
    .set('Host', hostA)
    .set('Cookie', bursar.cookies)
    .expect(200);
  assert.ok(
    (runView.body.run.lines as Array<{ code: string; description: string }>).some(
      (line) => line.code === 'DED1' && line.description === 'Staff loan repayment',
    ),
  );

  const inbox = await request(app.getHttpServer())
    .get('/api/v1/notifications')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(
    (inbox.body.notifications as Array<{ title: string }>).some(
      (n) => n.title === 'Payroll waiting for approval',
    ),
  );

  await postWithSession(app, hostA, `/api/v1/payroll/entries/${entryId}/approve`, {}, bursar, 403);
  await postWithSession(app, hostB, `/api/v1/payroll/entries/${entryId}/approve`, {}, adminB, 403);
  await postWithSession(app, hostA, `/api/v1/payroll/entries/${entryId}/approve`, {}, admin, 200);

  const listedAdmin = await request(app.getHttpServer())
    .get('/api/v1/payroll/entries')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const approved = (listedAdmin.body.entries as Array<{ id: string; status: string }>).find(
    (e) => e.id === entryId,
  );
  assert.equal(approved?.status, 'approved');

  const auto = await postWithSession(
    app,
    hostA,
    '/api/v1/payroll/entries',
    {
      periodMonth: '2026-11',
      staffId: staffTwoId,
      grossKobo: 4000000,
      deductions: [],
    },
    admin,
    201,
  );
  assert.equal(auto.body.entry.status, 'approved');
  assert.equal(auto.body.notifications.inApp, 0);

  const teacherEntries = await request(app.getHttpServer())
    .get('/api/v1/payroll/entries')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal((teacherEntries.body.entries as unknown[]).length, 0);

  await request(app.getHttpServer())
    .get(`/api/v1/payroll/runs/${runId}`)
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(403);

  await request(app.getHttpServer())
    .get('/api/v1/payroll/entries')
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(200)
    .expect((res) => {
      assert.equal((res.body.entries as unknown[]).length, 0);
    });

  const declinedStaff = await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Chika', familyName: `Pay${stamp}` },
    admin,
    201,
  );
  const waiting = await postWithSession(
    app,
    hostA,
    '/api/v1/payroll/entries',
    {
      periodMonth: '2026-12',
      staffId: declinedStaff.body.staff.id,
      grossKobo: 3000000,
      deductions: [{ amountKobo: 50000, description: 'Union dues' }],
    },
    bursar,
    201,
  );
  await postWithSession(
    app,
    hostA,
    `/api/v1/payroll/entries/${waiting.body.entry.id}/decline`,
    {},
    admin,
    200,
  );
});
