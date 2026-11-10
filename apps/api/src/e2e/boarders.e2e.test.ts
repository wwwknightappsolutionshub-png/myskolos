import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, newId } from '@myskolos/db';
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
const password = 'Boarders-E2E-99!';
const adminEmail = `admin.br.${stamp}@example.test`;
const teacherEmail = `teacher.br.${stamp}@example.test`;
const parentEmail = `parent.br.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Boarders E2E A',
    slug: `br-a-${stamp}`,
    primaryHost: `br-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  tenantId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Boarders Admin' },
    201,
  );
  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Plain Teacher',
      roleId: 'teacher',
    });
    await createSchoolAccount(client, {
      email: parentEmail,
      password,
      displayName: 'Boarder Parent',
      roleId: 'parent',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('boarders: parent requests leave-out, visitors hidden, late when not back', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const parent = await loginSession(app, hostA, { email: parentEmail, password });

  const hostel = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels',
    { name: `Glory ${stamp}`, genderFor: 'boys' },
    admin,
    201,
  );
  const hostelId = hostel.body.hostel.id as string;
  await patchWithSession(app, hostA, `/api/v1/hostels/${hostelId}`, { amountKobo: 5000000 }, admin, 200);
  const withRoom = await postWithSession(
    app,
    hostA,
    `/api/v1/hostels/${hostelId}/rooms`,
    { name: 'Dorm 1', beds: 4 },
    admin,
    201,
  );
  const roomId = (withRoom.body.hostel.rooms as Array<{ id: string; name: string }>).find((r) => r.name === 'Dorm 1')
    ?.id as string;

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `BR ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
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
      code: `BR${String(stamp).slice(-4)}`,
      displayName: 'JSS 1',
      educationStage: 'JSS',
      sequenceNo: (stamp % 700) + 21,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'JSS 1B' },
    admin,
    201,
  );
  const boy = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Boarder',
      familyName: 'Lad',
      dateOfBirth: '2014-02-02',
      gender: 'male',
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Parent',
        familyName: 'Lad',
        relationship: 'father',
        email: `g.br.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const boyId = boy.body.student.id as string;
  await postWithSession(
    app,
    hostA,
    `/api/v1/hostels/${hostelId}/boarders`,
    { studentId: boyId, roomId, academicYearId: yearId, academicTermId: termId },
    admin,
    201,
  );

  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const guardianId = newId();
    await client.query(
      `INSERT INTO guardians (id, given_name, family_name, email, account_id, created_by)
       VALUES ($1,'Parent','Lad',$2,$3,$4)`,
      [guardianId, parentEmail, parent.body.accountId, admin.body.accountId],
    );
    await client.query(
      `INSERT INTO student_guardian_links (id, student_id, guardian_id, relationship, created_by)
       VALUES ($1,$2,$3,'father',$4)`,
      [newId(), boyId, guardianId, admin.body.accountId],
    );
  });

  const parentVisitors = await request(app.getHttpServer())
    .get('/api/v1/hostels/visitors')
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  assert.equal((parentVisitors.body.visitors as unknown[]).length, 0);

  const parentMasters = await request(app.getHttpServer())
    .get('/api/v1/hostels/house-masters')
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  assert.equal((parentMasters.body.houseMasters as unknown[]).length, 0);

  const parentIncidents = await request(app.getHttpServer())
    .get('/api/v1/hostels/incidents')
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  assert.equal((parentIncidents.body.incidents as unknown[]).length, 0);

  const otherHostel = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels',
    { name: `Hidden ${stamp}`, genderFor: 'girls' },
    admin,
    201,
  );
  const otherHostelId = otherHostel.body.hostel.id as string;
  const parentHidden = await request(app.getHttpServer())
    .get(`/api/v1/hostels/${otherHostelId}`)
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(403);
  assert.equal(parentHidden.body.code, 'NOT_FOUND');

  const parentOwn = await request(app.getHttpServer())
    .get(`/api/v1/hostels/${hostelId}`)
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  assert.equal((parentOwn.body.hostel.houseMasters as unknown[]).length, 0);

  await request(app.getHttpServer())
    .get(`/api/v1/hostels/pupils?academicYearId=${yearId}`)
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(403);

  const requested = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels/leave-outs',
    {
      hostelId,
      studentId: boyId,
      startsOn: '2026-10-01',
      endsOn: '2026-10-03',
      reason: 'Family visit',
    },
    parent,
    201,
  );
  const leaveId = requested.body.leaveOut.id as string;
  const duplicate = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels/leave-outs',
    {
      hostelId,
      studentId: boyId,
      startsOn: '2026-10-05',
      endsOn: '2026-10-06',
      reason: 'Second request',
    },
    parent,
    403,
  );
  assert.equal(duplicate.body.code, 'LEAVE_ALREADY_OPEN');

  const teacherDenied = await patchWithSession(
    app,
    hostA,
    `/api/v1/hostels/leave-outs/${leaveId}`,
    { status: 'approved' },
    teacher,
    403,
  );
  assert.equal(teacherDenied.body.code, 'HOSTEL_FORBIDDEN');

  await patchWithSession(app, hostA, `/api/v1/hostels/leave-outs/${leaveId}`, { status: 'approved' }, admin, 200);
  await patchWithSession(app, hostA, `/api/v1/hostels/leave-outs/${leaveId}`, { status: 'out' }, admin, 200);

  await env.connections.withTenantClient(tenantA, async (client) => {
    await client.query(`UPDATE hostel_leave_outs SET ends_on = CURRENT_DATE - 1 WHERE id = $1`, [leaveId]);
  });

  const listed = await request(app.getHttpServer())
    .get('/api/v1/hostels/leave-outs')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const row = (listed.body.leaveOuts as Array<{ id: string; status: string }>).find((l) => l.id === leaveId);
  assert.equal(row?.status, 'late');
});
