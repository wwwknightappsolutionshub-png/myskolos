import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  loginSession,
  postUnsafe,
  postWithSession,
  patchWithSession,
} from './http-helpers.js';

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
const password = 'Wave4-E2E-99!';
const adminEmail = `admin.w4.${stamp}@example.test`;
const adminBEmail = `admin.w4b.${stamp}@example.test`;
const bursarEmail = `bursar.w4.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Wave4 E2E A',
    slug: `w4-a-${stamp}`,
    primaryHost: `w4-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Wave4 E2E B',
    slug: `w4-b-${stamp}`,
    primaryHost: `w4-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Wave4 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Wave4 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: bursarEmail,
      password,
      displayName: 'Wave4 Bursar',
      roleId: 'bursar',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('Wave 4: receipt PDF, expenses, staff bank export, PIN sales (no Paystack)', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const bursar = await loginSession(app, hostA, { email: bursarEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
  const agent = () => request(app.getHttpServer());

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `Wave4 Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    admin,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const term = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-terms',
    {
      academicYearId: yearId,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    },
    admin,
    201,
  );
  const termId = term.body.academicTerm.id as string;
  const grade = await postWithSession(
    app,
    hostA,
    '/api/v1/school/grade-levels',
    {
      code: `W4${String(stamp).slice(-4)}`,
      displayName: 'Wave4 Grade',
      educationStage: 'JSS',
      sequenceNo: (stamp % 400) + 40,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'Wave 4A' },
    admin,
    201,
  );
  const classId = klass.body.class.id as string;
  const student = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Pin',
      familyName: 'Buyer',
      dateOfBirth: '2014-03-03',
      gender: 'female',
      academicYearId: yearId,
      classGroupId: classId,
      guardian: {
        givenName: 'Guard',
        familyName: 'Buyer',
        relationship: 'mother',
        email: `guard.w4.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const studentId = student.body.student.id as string;

  const cat = await postWithSession(
    app,
    hostA,
    '/api/v1/ledger/expense-categories',
    { name: `Wave4 exp ${stamp}` },
    admin,
    201,
  );
  const expense = await postWithSession(
    app,
    hostA,
    '/api/v1/ledger/expenses',
    {
      categoryId: cat.body.category.id,
      amountKobo: 250000,
      incurredOn: '2026-10-02',
      description: 'Generator diesel',
    },
    admin,
    201,
  );
  assert.equal(expense.body.expense.status, 'pending_approval');
  const approvedExp = await postWithSession(
    app,
    hostA,
    `/api/v1/ledger/expenses/${expense.body.expense.id}/approve`,
    {},
    bursar,
    200,
  );
  assert.equal(approvedExp.body.expense.status, 'approved');

  const staff = await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Ada', familyName: `Bank${stamp}`, jobTitle: 'Teacher' },
    admin,
    201,
  );
  const staffId = staff.body.staff.id as string;
  const banked = await patchWithSession(
    app,
    hostA,
    `/api/v1/staff/${staffId}`,
    {
      bankName: 'Access Bank',
      accountName: 'Ada Bank',
      accountNumber: '0123456789',
    },
    admin,
    200,
  );
  assert.equal(banked.body.staff.accountNumber, '0123456789');
  assert.ok(String(banked.body.staff.accountNumberMasked).endsWith('6789'));

  const listed = await agent().get('/api/v1/staff').set('Host', hostA).set('Cookie', admin.cookies).expect(200);
  const listedRow = (listed.body.staff as Array<{ id: string; accountNumber: string | null }>).find(
    (s) => s.id === staffId,
  );
  assert.equal(listedRow?.accountNumber, null);

  const entry = await postWithSession(
    app,
    hostA,
    '/api/v1/payroll/entries',
    {
      periodMonth: '2026-10',
      staffId,
      grossKobo: 5000000,
      deductions: [],
    },
    bursar,
    201,
  );
  const entryId = entry.body.entry.id as string;
  const runId = entry.body.entry.payrollRunId as string;
  await postWithSession(app, hostA, `/api/v1/payroll/entries/${entryId}/approve`, {}, admin, 200);
  const exportDenied = await agent()
    .get(`/api/v1/payroll/runs/${runId}/bank-export.csv`)
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(403);
  void exportDenied;
  const csv = await agent()
    .get(`/api/v1/payroll/runs/${runId}/bank-export.csv`)
    .set('Host', hostA)
    .set('Cookie', bursar.cookies)
    .expect(200);
  assert.match(String(csv.text), /0123456789/);
  assert.match(String(csv.text), /net_kobo/);

  const schedule = await postWithSession(
    app,
    hostA,
    '/api/v1/fees/schedules',
    {
      name: 'Wave4 fees',
      academicYearId: yearId,
      academicTermId: termId,
      classGroupId: classId,
      dueOn: '2026-10-15',
      items: [{ code: 'TUI', description: 'Tuition', quantity: 1, unitPriceKobo: 100000 }],
    },
    admin,
    201,
  );
  await postWithSession(app, hostA, `/api/v1/fees/schedules/${schedule.body.schedule.id}/activate`, {}, admin, 200);
  const issued = await postWithSession(
    app,
    hostA,
    '/api/v1/fees/invoices',
    { feeScheduleId: schedule.body.schedule.id, studentIds: [studentId] },
    admin,
    201,
  );
  const invoiceId = issued.body.invoices[0].id as string;
  const pay = await postWithSession(
    app,
    hostA,
    '/api/v1/payments',
    {
      studentId,
      amountKobo: 100000,
      method: 'cash',
      paidOn: '2026-10-16',
      idempotencyKey: `w4-pay-${stamp}`,
      allocations: [{ invoiceId, amountKobo: 100000 }],
    },
    bursar,
    201,
  );
  const pdf = await agent()
    .get(`/api/v1/payments/${pay.body.payment.id}/receipt.pdf`)
    .set('Host', hostA)
    .set('Cookie', bursar.cookies)
    .expect(200);
  assert.ok(Buffer.isBuffer(pdf.body) ? pdf.body.toString('utf8', 0, 5) === '%PDF-' : String(pdf.text).startsWith('%PDF-'));
  await agent()
    .get(`/api/v1/payments/${pay.body.payment.id}/receipt.pdf`)
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(403);

  const pins = await postWithSession(
    app,
    hostA,
    '/api/v1/result-pins/batches',
    { academicTermId: termId, quantity: 2, usesPerPin: 3 },
    admin,
    201,
  );
  assert.equal(pins.body.pins.length, 2);
  const unpaidSale = await postWithSession(
    app,
    hostA,
    '/api/v1/result-pin-sales',
    { studentId, academicTermId: termId, quantity: 1, unitPriceKobo: 50000 },
    bursar,
    201,
  );
  const unpaidIssue = await postWithSession(
    app,
    hostA,
    `/api/v1/result-pin-sales/${unpaidSale.body.sale.id}/issue`,
    {},
    bursar,
    403,
  );
  assert.equal(unpaidIssue.body.code, 'PIN_SALE_UNPAID');
  await postWithSession(
    app,
    hostA,
    '/api/v1/payments',
    {
      studentId,
      amountKobo: 50000,
      method: 'cash',
      paidOn: '2026-10-17',
      idempotencyKey: `w4-pin-${stamp}`,
      allocations: [{ invoiceId: unpaidSale.body.sale.invoiceId, amountKobo: 50000 }],
    },
    bursar,
    201,
  );
  const issuedSale = await postWithSession(
    app,
    hostA,
    `/api/v1/result-pin-sales/${unpaidSale.body.sale.id}/issue`,
    {},
    bursar,
    200,
  );
  assert.equal(issuedSale.body.sale.status, 'issued');
  assert.equal(issuedSale.body.sale.serials.length, 1);
  const short = await postWithSession(
    app,
    hostA,
    '/api/v1/result-pin-sales',
    { studentId, academicTermId: termId, quantity: 2, unitPriceKobo: 50000 },
    bursar,
    403,
  );
  assert.equal(short.body.code, 'PIN_STOCK_SHORT');
  await agent()
    .get('/api/v1/result-pin-sales')
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(200)
    .expect((res) => {
      assert.equal((res.body.sales as unknown[]).length, 0);
    });
});
