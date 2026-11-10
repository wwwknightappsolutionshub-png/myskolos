import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, createStaffProfile } from '@myskolos/db';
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
let tenantId: string;
const stamp = Date.now();
const password = 'Hostel-E2E-99!';
const adminEmail = `admin.hs.${stamp}@example.test`;
const teacherEmail = `teacher.hs.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Hostel E2E A',
    slug: `hs-a-${stamp}`,
    primaryHost: `hs-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  tenantId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Hostel Admin' },
    201,
  );
  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Hostel Teacher',
      roleId: 'teacher',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('hostel module: create, house master one hostel, fee, room cap, one boarder per term, delete blocked', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const teacherAccountId = String(teacher.body.accountId);

  const teacherCtx = await request(app.getHttpServer())
    .get('/api/v1/hostels/context')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(403);
  assert.equal(teacherCtx.body.code, 'HOSTEL_FORBIDDEN');

  const ctx = await request(app.getHttpServer())
    .get('/api/v1/hostels/context')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(ctx.body.caps.admin, true);
  assert.equal(ctx.body.caps.canSetup, true);

  const hostel = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels',
    { name: `Agric ${stamp}`, genderFor: 'boys' },
    admin,
    201,
  );
  const hostelId = hostel.body.hostel.id as string;
  assert.equal(hostel.body.hostel.genderFor, 'boys');

  const hostelB = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels',
    { name: `Mary ${stamp}`, genderFor: 'girls' },
    admin,
    201,
  );
  const hostelBId = hostelB.body.hostel.id as string;

  await patchWithSession(app, hostA, `/api/v1/hostels/${hostelId}`, { amountKobo: 15000000 }, admin, 200);

  const room = await postWithSession(
    app,
    hostA,
    `/api/v1/hostels/${hostelId}/rooms`,
    { name: 'Room 4', beds: 1 },
    admin,
    201,
  );
  const roomId = (room.body.hostel.rooms as Array<{ id: string; name: string }>).find((r) => r.name === 'Room 4')
    ?.id as string;
  assert.ok(roomId);

  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createStaffProfile(client, String(admin.body.accountId), {
      givenName: 'Hostel',
      familyName: 'Teacher',
      accountId: teacherAccountId,
    });
  });

  const search = await request(app.getHttpServer())
    .get('/api/v1/hostels/staff?q=Hostel')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok((search.body.staff as Array<{ accountId: string }>).some((s) => s.accountId === teacherAccountId));

  await postWithSession(
    app,
    hostA,
    '/api/v1/hostels/house-masters',
    { staffAccountId: teacherAccountId, hostelId },
    admin,
    201,
  );
  const secondMaster = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels/house-masters',
    { staffAccountId: teacherAccountId, hostelId: hostelBId },
    admin,
    403,
  );
  assert.equal(secondMaster.body.code, 'HOUSE_MASTER_ASSIGNED');

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `HS ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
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
      name: 'First Term',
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
      code: `HS${String(stamp).slice(-4)}`,
      displayName: 'JSS 1',
      educationStage: 'JSS',
      sequenceNo: (stamp % 700) + 11,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'JSS 1H' },
    admin,
    201,
  );
  const boy = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Boarder',
      familyName: 'Boy',
      dateOfBirth: '2014-02-02',
      gender: 'male',
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Guard',
        familyName: 'Boy',
        relationship: 'father',
        email: `guard.hs.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const boyId = boy.body.student.id as string;
  const girl = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Boarder',
      familyName: 'Girl',
      dateOfBirth: '2014-03-03',
      gender: 'female',
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Guard',
        familyName: 'Girl',
        relationship: 'mother',
        email: `guard.hs.g.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const girlId = girl.body.student.id as string;

  const genderBlock = await postWithSession(
    app,
    hostA,
    `/api/v1/hostels/${hostelId}/boarders`,
    { studentId: girlId, roomId, academicYearId: yearId, academicTermId: termId },
    admin,
    403,
  );
  assert.equal(genderBlock.body.code, 'HOSTEL_GENDER');

  const assigned = await postWithSession(
    app,
    hostA,
    `/api/v1/hostels/${hostelId}/boarders`,
    { studentId: boyId, roomId, academicYearId: yearId, academicTermId: termId },
    admin,
    201,
  );
  assert.ok(assigned.body.assigned.ledgerChargeId);

  const boy2 = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Second',
      familyName: 'Boy',
      dateOfBirth: '2014-04-04',
      gender: 'male',
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Guard',
        familyName: 'Two',
        relationship: 'father',
        email: `guard.hs.2.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const full = await postWithSession(
    app,
    hostA,
    `/api/v1/hostels/${hostelId}/boarders`,
    { studentId: boy2.body.student.id, roomId, academicYearId: yearId, academicTermId: termId },
    admin,
    403,
  );
  assert.equal(full.body.code, 'ROOM_FULL');

  const blockedDelete = await request(app.getHttpServer())
    .delete(`/api/v1/hostels/${hostelId}`)
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .expect(403);
  assert.equal(blockedDelete.body.code, 'HOSTEL_HAS_BOARDERS');

  const incident = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels/incidents',
    {
      hostelId,
      title: 'Lights out',
      location: 'Room 4',
      incidentDate: '2026-09-10',
      incidentTime: '21:15',
      fatalityCode: 'none',
      supportNeeds: 'None',
      otherComments: 'Checked the corridor.',
    },
    admin,
    201,
  );
  assert.ok(incident.body.incident.id);

  const leave = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels/leave-outs',
    {
      hostelId,
      studentId: boyId,
      startsOn: '2026-10-01',
      endsOn: '2026-10-03',
      reason: 'Family event',
    },
    admin,
    201,
  );
  assert.ok(leave.body.leaveOut.id);

  const cal = await request(app.getHttpServer())
    .get('/api/v1/calendar')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(
    (cal.body.events as Array<{ title: string }>).some((e) => String(e.title).includes('Hostel leave-out')),
  );

  const visitor = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels/visitors',
    { hostelId, visitorName: 'Uncle Bode', purpose: 'Visit' },
    admin,
    201,
  );
  assert.ok(visitor.body.visitor.id);

  const boys = await request(app.getHttpServer())
    .get(`/api/v1/hostels/boarders?genderFor=boys&academicTermId=${termId}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal((boys.body.boarders as unknown[]).length, 1);

  const profile = await request(app.getHttpServer())
    .get(`/api/v1/students/${boyId}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(profile.body.student.hostelThisTerm ?? ''), /Agric/);
});
