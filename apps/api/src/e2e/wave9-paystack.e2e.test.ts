import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import { PAYSTACK_OUTBOX_HMAC_LAB, signPaystackBody } from '../paystack-dispatch.js';
import {
  TEST_ORIGIN,
  loginSession,
  postUnsafe,
  postWithSession,
  seedPlatformAdminWithMfa,
  platformLoginSession,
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
let tenantId: string;
let outboxRoot: string;
const stamp = Date.now();
const password = 'Wave9-E2E-99!';
const adminEmail = `admin.w9.${stamp}@example.test`;
const bursarEmail = `bursar.w9.${stamp}@example.test`;
const parentEmail = `parent.w9.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  outboxRoot = mkdtempSync(join(tmpdir(), 'ms-w9-psk-'));
  process.env.PRIVATE_FILE_ROOT = outboxRoot;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Wave9 E2E A',
    slug: `w9-a-${stamp}`,
    primaryHost: `w9-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  tenantId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Wave9 Admin' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: bursarEmail,
      password,
      displayName: 'Wave9 Bursar',
      roleId: 'bursar',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
  if (outboxRoot) rmSync(outboxRoot, { recursive: true, force: true });
});

async function postWebhook(payload: object, secret = PAYSTACK_OUTBOX_HMAC_LAB) {
  const raw = JSON.stringify(payload);
  return request(app.getHttpServer())
    .post('/api/v1/paystack/webhook')
    .set('Host', hostA)
    .set('Content-Type', 'application/json')
    .set('x-paystack-signature', signPaystackBody(raw, secret))
    .send(raw);
}

test('Wave 9: Paystack outbox checkout, webhook, SaaS ledger split, CR-12 404', { timeout: 180000 }, async () => {
  const creds = await seedPlatformAdminWithMfa(app, hostA, `plat.w9.${stamp}@platform.test`);
  const platform = await platformLoginSession(app, hostA, creds);
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const bursar = await loginSession(app, hostA, { email: bursarEmail, password });
  const agent = () => request(app.getHttpServer());

  await postWithSession(
    app,
    hostA,
    '/api/v1/platform/paystack-settings',
    { adapter: 'none' },
    platform,
    200,
  );

  const disabled = await postWithSession(
    app,
    hostA,
    '/api/v1/fees/invoices/00000000-0000-4000-8000-000000000001/paystack-checkout',
    {},
    admin,
    400,
  );
  assert.equal(disabled.body.code, 'PAYSTACK_DISABLED');

  const liveIncomplete = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/paystack-settings',
    { adapter: 'live' },
    platform,
    400,
  );
  assert.equal(liveIncomplete.body.code, 'PAYSTACK_LIVE_INCOMPLETE');

  const saved = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/paystack-settings',
    { adapter: 'outbox' },
    platform,
    200,
  );
  assert.equal(saved.body.adapter, 'outbox');

  const schoolDenied = await agent()
    .get('/api/v1/platform/paystack-settings')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies);
  assert.ok(schoolDenied.status === 401 || schoolDenied.status === 403);

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `Wave9 Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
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
      code: `W9${String(stamp).slice(-4)}`,
      displayName: 'Wave9 Grade',
      educationStage: 'JSS',
      sequenceNo: (stamp % 400) + 50,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'Wave 9A' },
    admin,
    201,
  );
  const classId = klass.body.class.id as string;
  const student = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Ada',
      familyName: 'Pay',
      dateOfBirth: '2014-03-03',
      gender: 'female',
      academicYearId: yearId,
      classGroupId: classId,
      guardian: {
        givenName: 'Guard',
        familyName: 'Pay',
        relationship: 'mother',
        email: `guard.w9.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const studentId = student.body.student.id as string;
  const detail = await agent()
    .get(`/api/v1/students/${studentId}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const guardianId = String(
    detail.body.guardians[0].guardianId ?? detail.body.guardians[0].guardian?.id,
  );
  await postWithSession(
    app,
    hostA,
    '/api/v1/portal/access/guardian',
    {
      guardianId,
      email: parentEmail,
      password,
      displayName: 'Wave9 Parent',
    },
    admin,
    201,
  );
  const parent = await loginSession(app, hostA, { email: parentEmail, password });

  const schedule = await postWithSession(
    app,
    hostA,
    '/api/v1/fees/schedules',
    {
      name: 'Wave9 fees',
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
  const feeCheckout = await postWithSession(
    app,
    hostA,
    `/api/v1/fees/invoices/${invoiceId}/paystack-checkout`,
    {},
    admin,
    201,
  );
  assert.equal(feeCheckout.body.checkout.liveConnection, false);
  assert.notEqual(feeCheckout.body.checkout.status, 'paid');

  const badSig = await request(app.getHttpServer())
    .post('/api/v1/paystack/webhook')
    .set('Host', hostA)
    .set('Content-Type', 'application/json')
    .set('x-paystack-signature', '00')
    .send(JSON.stringify({ event: 'charge.success', data: { id: 'x', reference: 'msk-none', amount: 100000 } }));
  assert.equal(badSig.status, 400);
  assert.equal(badSig.body.code, 'PAYSTACK_SIGNATURE_INVALID');

  await postWithSession(
    app,
    hostA,
    '/api/v1/result-pins/batches',
    { academicTermId: termId, quantity: 2, usesPerPin: 3 },
    admin,
    201,
  );
  const pinCheckout = await postWithSession(
    app,
    hostA,
    `/api/v1/portal/children/${studentId}/pin-checkout`,
    { academicTermId: termId, quantity: 1 },
    parent,
    201,
  );
  assert.equal(pinCheckout.body.checkout.kind, 'pin_sale');
  const pinRef = pinCheckout.body.checkout.reference as string;
  const pinPaid = await postWebhook({
    event: 'charge.success',
    data: {
      id: `pin-${stamp}`,
      reference: pinRef,
      amount: pinCheckout.body.checkout.amountKobo,
      status: 'success',
    },
  });
  assert.equal(pinPaid.body.outcome, 'applied');
  const sales = await agent().get('/api/v1/result-pin-sales').set('Host', hostA).set('Cookie', bursar.cookies).expect(200);
  const issuedPin = (sales.body.sales as Array<{ status: string; serials: string[] }>).find(
    (s) => s.status === 'issued',
  );
  assert.ok(issuedPin);
  assert.equal(issuedPin.serials.length, 1);

  const catalogue = await agent().get('/api/v1/result-pins').set('Host', hostA).set('Cookie', admin.cookies);
  assert.equal(catalogue.status, 404);

  const staff = await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Ife', familyName: `Pay${stamp}`, jobTitle: 'Teacher' },
    admin,
    201,
  );
  const entry = await postWithSession(
    app,
    hostA,
    '/api/v1/payroll/entries',
    { periodMonth: '2026-11', staffId: staff.body.staff.id, grossKobo: 5000000, deductions: [] },
    bursar,
    201,
  );
  const runId = entry.body.entry.payrollRunId as string;
  await postWithSession(app, hostA, `/api/v1/payroll/entries/${entry.body.entry.id}/approve`, {}, admin, 200);
  const payout = await postWithSession(
    app,
    hostA,
    `/api/v1/payroll/runs/${runId}/paystack-payout`,
    {},
    admin,
    201,
  );
  assert.equal(payout.body.checkout.liveConnection, false);
  assert.equal(payout.body.checkout.kind, 'payroll_payout');
  const bursarPayout = await postWithSession(
    app,
    hostA,
    `/api/v1/payroll/runs/${runId}/paystack-payout`,
    {},
    bursar,
    403,
  );
  assert.equal(bursarPayout.body.code, 'PAYROLL_ADMIN_REQUIRED');

  const sub = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/cc/subscriptions',
    { tenantId, periodLabel: '2026-11', amountMinor: 250000 },
    platform,
    201,
  );
  const saas = await postWithSession(
    app,
    hostA,
    `/api/v1/platform/cc/subscriptions/${sub.body.subscription.id}/paystack-checkout`,
    {},
    platform,
    201,
  );
  assert.equal(saas.body.checkout.kind, 'saas_subscription');
  assert.match(String(saas.body.note), /SaaS ledger/);
  const saasHook = await postWebhook({
    event: 'charge.success',
    data: {
      id: `saas-${stamp}`,
      reference: saas.body.checkout.reference,
      amount: 250000,
      status: 'success',
    },
  });
  assert.equal(saasHook.body.outcome, 'applied');
  const subs = await agent()
    .get('/api/v1/platform/cc/subscriptions')
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  const paidSaas = (subs.body.subscriptions as Array<{ id: string; status: string }>).find(
    (s) => s.id === sub.body.subscription.id,
  );
  assert.equal(paidSaas?.status, 'paid_paystack');
  const schoolPays = await agent()
    .get('/api/v1/payments')
    .set('Host', hostA)
    .set('Cookie', bursar.cookies)
    .expect(200);
  const leaked = (schoolPays.body.payments as Array<{ amountKobo: number; method: string }>).some(
    (p) => p.amountKobo === 250000 && p.method === 'paystack',
  );
  assert.equal(leaked, false);

  const outbox = await agent()
    .get('/api/v1/platform/paystack-outbox')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(200);
  assert.ok((outbox.body.items as unknown[]).length >= 1);
});
