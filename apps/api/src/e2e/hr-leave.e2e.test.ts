import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, createStaffProfile } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import { TEST_ORIGIN, loginSession, postUnsafe, postWithSession } from './http-helpers.js';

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
const password = 'L5-Lv-E2E-99!';
const adminEmail = `admin.l5.${stamp}@example.test`;
const adminBEmail = `admin.l5b.${stamp}@example.test`;
const teacherEmail = `teach.l5.${stamp}@example.test`;
const studentEmail = `student.l5.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L5 Leave A',
    slug: `l5-a-${stamp}`,
    primaryHost: `l5-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L5 Leave B',
    slug: `l5-b-${stamp}`,
    primaryHost: `l5-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L5 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L5 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const teacher = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Leave Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, teacher.id, {
      givenName: 'Leave',
      familyName: 'Teacher',
      accountId: teacher.id,
    });
    await createSchoolAccount(client, {
      email: studentEmail,
      password,
      displayName: 'L5 Student',
      roleId: 'student',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L5 HR leave: apply, overlap, approve, balance, reject, isolation',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const student = await loginSession(app, hostA, { email: studentEmail, password });
    const agent = () => request(app.getHttpServer());

    await agent().get('/api/v1/hr/leave/requests').set('Host', hostA).expect(401);
    await agent()
      .get('/api/v1/hr/admin')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(404);

    const teacherType = await postWithSession(
      app,
      hostA,
      '/api/v1/hr/leave/types',
      { code: 'ANNUAL', name: 'Annual', entitlementDaysPerYear: 10 },
      teacher,
      403,
    );
    assert.equal(teacherType.body.code, 'ROLE_REQUIRED');

    const studentList = await agent()
      .get('/api/v1/hr/leave/requests')
      .set('Host', hostA)
      .set('Cookie', student.cookies)
      .expect(403);
    assert.equal(studentList.body.code, 'PORTAL_STAFF_REQUIRED');

    const createdType = await postWithSession(
      app,
      hostA,
      '/api/v1/hr/leave/types',
      { code: `AN${String(stamp).slice(-4)}`, name: 'Annual', entitlementDaysPerYear: 10 },
      admin,
      201,
    );
    const typeId = createdType.body.type.id as string;

    const applied = await postWithSession(
      app,
      hostA,
      '/api/v1/hr/leave/requests',
      {
        leaveTypeId: typeId,
        startsOn: '2026-11-10',
        endsOn: '2026-11-12',
        reason: 'Family event in town',
      },
      teacher,
      201,
    );
    assert.equal(applied.body.request.status, 'pending');
    assert.equal(applied.body.request.days, 3);
    const requestId = applied.body.request.id as string;

    const overlap = await postWithSession(
      app,
      hostA,
      '/api/v1/hr/leave/requests',
      {
        leaveTypeId: typeId,
        startsOn: '2026-11-12',
        endsOn: '2026-11-13',
        reason: 'Overlap should fail',
      },
      teacher,
      403,
    );
    assert.equal(overlap.body.code, 'LEAVE_OVERLAP');

    const teacherApprove = await postWithSession(
      app,
      hostA,
      `/api/v1/hr/leave/requests/${requestId}/approve`,
      {},
      teacher,
      403,
    );
    assert.equal(teacherApprove.body.code, 'ROLE_REQUIRED');

    const approved = await postWithSession(
      app,
      hostA,
      `/api/v1/hr/leave/requests/${requestId}/approve`,
      { note: 'Cover arranged' },
      admin,
      200,
    );
    assert.equal(approved.body.request.status, 'approved');

    const balances = await agent()
      .get('/api/v1/hr/leave/balances')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(200);
    const mine = (balances.body.balances as Array<{ remainingDays: number; approvedDays: number }>).find(
      (b) => b.approvedDays === 3,
    );
    assert.ok(mine);
    assert.equal(mine.remainingDays, 7);

    const over = await postWithSession(
      app,
      hostA,
      '/api/v1/hr/leave/requests',
      {
        leaveTypeId: typeId,
        startsOn: '2026-12-01',
        endsOn: '2026-12-10',
        reason: 'Too many days',
      },
      teacher,
      403,
    );
    assert.equal(over.body.code, 'LEAVE_BALANCE');

    const second = await postWithSession(
      app,
      hostA,
      '/api/v1/hr/leave/requests',
      {
        leaveTypeId: typeId,
        startsOn: '2026-12-01',
        endsOn: '2026-12-02',
        reason: 'Short trip',
      },
      teacher,
      201,
    );
    const rejected = await postWithSession(
      app,
      hostA,
      `/api/v1/hr/leave/requests/${second.body.request.id}/reject`,
      { note: 'Busy week' },
      admin,
      200,
    );
    assert.equal(rejected.body.request.status, 'rejected');

    const history = await agent()
      .get(`/api/v1/hr/leave/requests/${requestId}`)
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(200);
    assert.ok(
      (history.body.history as Array<{ action: string }>).some((h) => h.action === 'approve'),
    );

    await postWithSession(
      app,
      hostB,
      `/api/v1/hr/leave/requests/${requestId}/approve`,
      {},
      adminB,
      403,
    );
    const schoolB = await agent()
      .get('/api/v1/hr/leave/requests')
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200);
    assert.equal(
      (schoolB.body.requests as Array<{ id: string }>).some((r) => r.id === requestId),
      false,
    );
  },
);
