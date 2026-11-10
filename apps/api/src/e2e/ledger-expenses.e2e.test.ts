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
const password = 'Expense-E2E-99!';
const adminEmail = `admin.exp.${stamp}@example.test`;
const bursarEmail = `bursar.exp.${stamp}@example.test`;
const adminBEmail = `admin.b.exp.${stamp}@example.test`;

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
    displayName: 'Expense E2E A',
    slug: `exp-a-${stamp}`,
    primaryHost: `exp-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Expense E2E B',
    slug: `exp-b-${stamp}`,
    primaryHost: `exp-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();

  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Expense Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Expense Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: bursarEmail,
      password,
      displayName: 'Expense Bursar',
      roleId: 'bursar',
    }),
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('expense checker: admin raises for bursar, bursar raises for admin, tenant isolation', async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const bursar = await loginSession(app, hostA, { email: bursarEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
  await disableSchoolQuietHours(app, hostA, admin);

  const cat = await postWithSession(
    app,
    hostA,
    '/api/v1/ledger/expense-categories',
    { name: `Diesel ${stamp}` },
    admin,
    201,
  );
  const categoryId = cat.body.category.id as string;

  const raisedByAdmin = await postWithSession(
    app,
    hostA,
    '/api/v1/ledger/expenses',
    {
      categoryId,
      amountKobo: 8500000,
      incurredOn: '2026-11-01',
      description: 'HubSeed diesel and supplies',
    },
    admin,
    201,
  );
  assert.equal(raisedByAdmin.body.expense.status, 'pending_approval');
  assert.equal(raisedByAdmin.body.expense.awaitingRole, 'finance');
  assert.equal(raisedByAdmin.body.notifications.inApp, 1);
  assert.ok(Array.isArray(raisedByAdmin.body.notifications.email));
  assert.equal(raisedByAdmin.body.notifications.email.length, 1);
  assert.ok(Array.isArray(raisedByAdmin.body.notifications.whatsapp));

  const bursarInbox = await request(app.getHttpServer())
    .get('/api/v1/notifications')
    .set('Host', hostA)
    .set('Cookie', bursar.cookies)
    .expect(200);
  assert.ok(
    (bursarInbox.body.notifications as Array<{ title: string; body: string }>).some(
      (n) => n.title === 'Expense waiting for approval' && n.body.includes('raised by school admin'),
    ),
  );

  const expenseId = raisedByAdmin.body.expense.id as string;
  await postWithSession(app, hostA, `/api/v1/ledger/expenses/${expenseId}/approve`, {}, admin, 403);
  await postWithSession(
    app,
    hostB,
    `/api/v1/ledger/expenses/${expenseId}/approve`,
    {},
    adminB,
    403,
  );

  const approvedByBursar = await postWithSession(
    app,
    hostA,
    `/api/v1/ledger/expenses/${expenseId}/approve`,
    {},
    bursar,
    200,
  );
  assert.equal(approvedByBursar.body.expense.status, 'approved');

  const raisedByBursar = await postWithSession(
    app,
    hostA,
    '/api/v1/ledger/expenses',
    {
      categoryId,
      amountKobo: 1200000,
      incurredOn: '2026-11-02',
      description: 'Stationery',
    },
    bursar,
    201,
  );
  assert.equal(raisedByBursar.body.expense.status, 'pending_approval');
  assert.equal(raisedByBursar.body.expense.awaitingRole, 'school_admin');
  assert.equal(raisedByBursar.body.notifications.inApp, 1);

  const adminInbox = await request(app.getHttpServer())
    .get('/api/v1/notifications')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(
    (adminInbox.body.notifications as Array<{ title: string; body: string }>).some(
      (n) => n.title === 'Expense waiting for approval' && n.body.includes('raised by accounts'),
    ),
  );

  const bursarExpenseId = raisedByBursar.body.expense.id as string;
  await postWithSession(
    app,
    hostA,
    `/api/v1/ledger/expenses/${bursarExpenseId}/approve`,
    {},
    bursar,
    403,
  );
  const approvedByAdmin = await postWithSession(
    app,
    hostA,
    `/api/v1/ledger/expenses/${bursarExpenseId}/approve`,
    {},
    admin,
    200,
  );
  assert.equal(approvedByAdmin.body.expense.status, 'approved');

  const listed = await request(app.getHttpServer())
    .get('/api/v1/ledger/expenses')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const rows = listed.body.expenses as Array<{ id: string; status: string }>;
  assert.ok(rows.some((r) => r.id === expenseId && r.status === 'approved'));
  assert.ok(rows.some((r) => r.id === bursarExpenseId && r.status === 'approved'));

  const csv = await request(app.getHttpServer())
    .get('/api/v1/ledger/expenses.csv')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(csv.text), /expense_number/);
  assert.match(String(csv.text), /status/);
});
