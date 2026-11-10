import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { GL_ACCOUNTS, TenantAccessError, createSchoolAccount, postBalancedJournal } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import { TEST_ORIGIN, loginSession, postUnsafe, postWithSession, patchWithSession } from './http-helpers.js';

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
let tenantAId: string;
const stamp = Date.now();
const password = 'L13-Close-E2E-99!';
const adminEmail = `admin.l13.${stamp}@example.test`;
const admin2Email = `admin2.l13.${stamp}@example.test`;
const adminBEmail = `admin.l13b.${stamp}@example.test`;
const teacherEmail = `teach.l13.${stamp}@example.test`;
const yearName = `Close Year ${stamp}`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L13 Close A',
    slug: `l13-a-${stamp}`,
    primaryHost: `l13-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L13 Close B',
    slug: `l13-b-${stamp}`,
    primaryHost: `l13-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  tenantAId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L13 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L13 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'L13 Teacher',
      roleId: 'teacher',
    });
    await createSchoolAccount(client, {
      email: admin2Email,
      password,
      displayName: 'L13 Admin Two',
      roleId: 'school_admin',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'Step 13: period lock, trial balance, cashbook review, deletion inbox, isolation',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const admin2 = await loginSession(app, hostA, { email: admin2Email, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const agent = () => request(app.getHttpServer());

    const year = await postWithSession(
      app,
      hostA,
      '/api/v1/school/academic-years',
      { name: yearName, startsOn: '2026-09-01', endsOn: '2027-07-31' },
      admin,
      201,
    );
    const term = await postWithSession(
      app,
      hostA,
      '/api/v1/school/academic-terms',
      {
        academicYearId: year.body.academicYear.id,
        name: 'Term 1',
        startsOn: '2026-09-01',
        endsOn: '2026-12-15',
        sequenceNo: 1,
      },
      admin,
      201,
    );
    const termId = term.body.academicTerm.id as string;

    await agent()
      .get('/api/v1/accounting/periods')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(403);

    const periods = await agent()
      .get('/api/v1/accounting/periods')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.ok(
      (periods.body.periods as Array<{ academicTermId: string }>).some((p) => p.academicTermId === termId),
    );

    const tenantA = await env.registry.getById(tenantAId);
    assert.ok(tenantA);
    const actorId = String(admin.body.accountId ?? '');
    assert.ok(actorId);

    await env.connections.withTenantClient(tenantA, (c) =>
      postBalancedJournal(c, actorId, {
        occurredOn: '2026-10-01',
        sourceType: 'payment',
        sourceId: '11111111-1111-4111-8111-111111111111',
        narration: 'Staff-recorded cash for close test',
        lines: [
          { account: GL_ACCOUNTS.cash, debitKobo: 500 },
          { account: GL_ACCOUNTS.feesReceivable, creditKobo: 500 },
        ],
      }),
    );

    const trial = await agent()
      .get(`/api/v1/accounting/trial-balance?academicTermId=${termId}`)
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.equal(trial.body.trial.debitKobo, trial.body.trial.creditKobo);
    assert.ok(trial.body.trial.debitKobo >= 500);

    await postWithSession(app, hostA, `/api/v1/accounting/periods/${termId}/lock`, {}, admin, 200);

    await assert.rejects(
      () =>
        env.connections.withTenantClient(tenantA, (c) =>
          postBalancedJournal(c, actorId, {
            occurredOn: '2026-10-02',
            sourceType: 'payment',
            sourceId: '22222222-2222-4222-8222-222222222222',
            narration: 'Must fail when period locked',
            lines: [
              { account: GL_ACCOUNTS.cash, debitKobo: 100 },
              { account: GL_ACCOUNTS.feesReceivable, creditKobo: 100 },
            ],
          }),
        ),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'PERIOD_LOCKED',
    );

    await postWithSession(
      app,
      hostA,
      `/api/v1/accounting/periods/${termId}/reopen`,
      { reason: 'Need to post a documented reversal' },
      admin,
      200,
    );

    const cash = await postWithSession(
      app,
      hostA,
      '/api/v1/accounting/cashbook',
      {
        academicTermId: termId,
        statementRef: 'STMT-L13-01',
        statementClosingKobo: 500,
      },
      admin,
      201,
    );
    const reconId = cash.body.reconciliation.id as string;
    await postWithSession(app, hostA, `/api/v1/accounting/cashbook/${reconId}/submit`, {}, admin, 200);
    const selfReview = await postWithSession(
      app,
      hostA,
      `/api/v1/accounting/cashbook/${reconId}/review`,
      { decision: 'reviewed', reviewNote: 'Looks aligned' },
      admin,
      403,
    );
    assert.equal(selfReview.body.code, 'CASHBOOK_REVIEWER_SAME');
    const reviewed = await postWithSession(
      app,
      hostA,
      `/api/v1/accounting/cashbook/${reconId}/review`,
      { decision: 'reviewed', reviewNote: 'Looks aligned' },
      admin2,
      200,
    );
    assert.equal(reviewed.body.reconciliation.status, 'reviewed');

    await agent()
      .get(`/api/v1/accounting/cashbook?academicTermId=${termId}`)
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200)
      .then((res) => {
        assert.equal(
          (res.body.reconciliations as Array<{ id: string }>).some((r) => r.id === reconId),
          false,
        );
      });

    const created = await postWithSession(
      app,
      hostA,
      '/api/v1/account/deletion-requests',
      { requestKind: 'own_login', subjectNote: 'Please review my login at this school' },
      teacher,
      201,
    );
    const delId = created.body.request.id as string;
    await agent()
      .get('/api/v1/school/control-centre/deletion-requests')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(403);
    await agent()
      .get('/api/v1/school/control-centre/deletion-requests')
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200)
      .then((res) => {
        assert.equal((res.body.requests as Array<{ id: string }>).some((r) => r.id === delId), false);
      });
    const listed = await agent()
      .get('/api/v1/school/control-centre/deletion-requests')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.ok((listed.body.requests as Array<{ id: string }>).some((r) => r.id === delId));
    const recorded = await patchWithSession(
      app,
      hostA,
      `/api/v1/school/control-centre/deletion-requests/${delId}`,
      { decision: 'recorded', reviewNote: 'Logged only — no purge' },
      admin,
      200,
    );
    assert.equal(recorded.body.request.status, 'recorded');

    await agent().get('/api/v1/hr/admin').set('Host', hostA).set('Cookie', admin.cookies).expect(404);
    await agent().get('/api/v1/ai/marking').set('Host', hostA).set('Cookie', admin.cookies).expect(404);
  },
);
