import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount } from '@myskolos/db';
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
      if (!(t.slice(0, i) in process.env)) process.env[t.slice(0, i)] = t.slice(i + 1);
    }
  }
}

let app: INestApplication;
let env: TestEnv;
let hostA: string;
let hostB: string;
let tenantAId: string;
const stamp = Date.now();
const password = 'L7-Bhv-E2E-99!';
const adminEmail = `admin.l7.${stamp}@example.test`;
const adminBEmail = `admin.l7b.${stamp}@example.test`;
const teacherEmail = `teach.l7.${stamp}@example.test`;
const teacher2Email = `teach2.l7.${stamp}@example.test`;
const parentEmail = `parent.l7.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L7 Behaviour A',
    slug: `l7-a-${stamp}`,
    primaryHost: `l7-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L7 Behaviour B',
    slug: `l7-b-${stamp}`,
    primaryHost: `l7-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  tenantAId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L7 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L7 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Behaviour Teacher',
      roleId: 'teacher',
    });
    await createSchoolAccount(client, {
      email: teacher2Email,
      password,
      displayName: 'Other Teacher',
      roleId: 'teacher',
    });
    await createSchoolAccount(client, {
      email: parentEmail,
      password,
      displayName: 'Behaviour Parent',
      roleId: 'parent',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L7 behaviour: incident, need-to-know, decision, follow-up, isolation',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const teacher2 = await loginSession(app, hostA, { email: teacher2Email, password });
    const parent = await loginSession(app, hostA, { email: parentEmail, password });
    const agent = () => request(app.getHttpServer());

    await agent().get('/api/v1/behaviour/incidents').set('Host', hostA).expect(401);
    const parentList = await agent()
      .get('/api/v1/behaviour/incidents')
      .set('Host', hostA)
      .set('Cookie', parent.cookies)
      .expect(403);
    assert.equal(parentList.body.code, 'BEHAVIOUR_FORBIDDEN');

    const year = await postWithSession(
      app,
      hostA,
      '/api/v1/school/academic-years',
      { name: `L7 ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
      admin,
      201,
    );
    const grade = await postWithSession(
      app,
      hostA,
      '/api/v1/school/grade-levels',
      {
        code: `L7${String(stamp).slice(-4)}`,
        displayName: 'JSS 1',
        educationStage: 'JSS',
        sequenceNo: (stamp % 700) + 41,
      },
      admin,
      201,
    );
    const klass = await postWithSession(
      app,
      hostA,
      '/api/v1/school/classes',
      { academicYearId: year.body.academicYear.id, gradeLevelId: grade.body.gradeLevel.id, name: 'JSS 1B' },
      admin,
      201,
    );
    const pupil = await postWithSession(
      app,
      hostA,
      '/api/v1/students',
      {
        givenName: 'Behave',
        familyName: 'Pupil',
        dateOfBirth: '2014-04-04',
        gender: 'female',
        academicYearId: year.body.academicYear.id,
        classGroupId: klass.body.class.id,
        guardian: {
          givenName: 'Guard',
          familyName: 'Pupil',
          relationship: 'mother',
          email: parentEmail,
        },
      },
      admin,
      201,
    );
    const studentId = pupil.body.student.id as string;
    const tenantA = await env.registry.getById(tenantAId);
    assert.ok(tenantA);
    await env.connections.withTenantClient(tenantA, async (client) => {
      await client.query(
        `UPDATE guardians SET account_id = (SELECT id FROM school_accounts WHERE lower(email) = $1 LIMIT 1)
         WHERE lower(email) = $1 AND account_id IS NULL`,
        [parentEmail.toLowerCase()],
      );
    });

    await agent()
      .post('/api/v1/behaviour/incidents')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .set('Origin', TEST_ORIGIN)
      .send({
        happenedOn: '2026-11-07',
        title: 'Missing CSRF',
        body: 'Must not persist without CSRF.',
        studentIds: [studentId],
      })
      .expect(403);

    const created = await postWithSession(
      app,
      hostA,
      '/api/v1/behaviour/incidents',
      {
        happenedOn: '2026-11-07',
        title: 'Corridor push',
        body: 'Two pupils pushed after assembly.',
        studentIds: [studentId],
      },
      teacher,
      201,
    );
    const mine = (created.body.incidents as Array<{ id: string; title: string }>).find(
      (i) => i.title === 'Corridor push',
    );
    assert.ok(mine);
    const incidentId = mine.id;

    const otherTeacher = await agent()
      .get('/api/v1/behaviour/incidents')
      .set('Host', hostA)
      .set('Cookie', teacher2.cookies)
      .expect(200);
    assert.equal(
      (otherTeacher.body.incidents as Array<{ id: string }>).some((i) => i.id === incidentId),
      false,
    );
    await agent()
      .get(`/api/v1/behaviour/incidents/${incidentId}`)
      .set('Host', hostA)
      .set('Cookie', teacher2.cookies)
      .expect(403);

    const me2 = await agent()
      .get('/api/v1/auth/me')
      .set('Host', hostA)
      .set('Cookie', teacher2.cookies)
      .expect(200);
    const teacher2Id = String(me2.body.accountId ?? me2.body.id ?? '');
    assert.ok(teacher2Id);
    await postWithSession(
      app,
      hostA,
      `/api/v1/behaviour/incidents/${incidentId}/assign`,
      { assigneeAccountId: teacher2Id },
      admin,
      200,
    );
    const assignedList = await agent()
      .get('/api/v1/behaviour/incidents')
      .set('Host', hostA)
      .set('Cookie', teacher2.cookies)
      .expect(200);
    assert.equal(
      (assignedList.body.incidents as Array<{ id: string }>).some((i) => i.id === incidentId),
      true,
    );

    const teacherDecide = await postWithSession(
      app,
      hostA,
      `/api/v1/behaviour/incidents/${incidentId}/decide`,
      { outcome: 'Restorative talk' },
      teacher,
      403,
    );
    assert.equal(teacherDecide.body.code, 'BEHAVIOUR_FORBIDDEN');

    const decided = await postWithSession(
      app,
      hostA,
      `/api/v1/behaviour/incidents/${incidentId}/decide`,
      { outcome: 'Restorative conversation with form teacher', confidentialNotes: 'Staff only' },
      admin,
      200,
    );
    assert.equal(decided.body.incident.status, 'decided');
    assert.equal(decided.body.decision.outcome.includes('Restorative'), true);

    const again = await postWithSession(
      app,
      hostA,
      `/api/v1/behaviour/incidents/${incidentId}/decide`,
      { outcome: 'Second decision' },
      admin,
      403,
    );
    assert.equal(again.body.code, 'BEHAVIOUR_DECIDED');

    const followed = await postWithSession(
      app,
      hostA,
      `/api/v1/behaviour/incidents/${incidentId}/followups`,
      { body: 'Form teacher check-in', dueOn: '2026-11-14' },
      teacher,
      201,
    );
    const followId = (followed.body.followups as Array<{ id: string; status: string }>)[0]?.id;
    assert.ok(followId);
    const done = await postWithSession(
      app,
      hostA,
      `/api/v1/behaviour/followups/${followId}/complete`,
      {},
      teacher,
      200,
    );
    assert.equal((done.body.followups as Array<{ status: string }>)[0]?.status, 'done');

    const parentStudent = await agent()
      .get(`/api/v1/students/${studentId}`)
      .set('Host', hostA)
      .set('Cookie', parent.cookies);
    assert.ok(parentStudent.status === 200 || parentStudent.status === 403);
    if (parentStudent.status === 200) {
      assert.equal((parentStudent.body.behaviour.records as unknown[]).length, 0);
      assert.equal((parentStudent.body.behaviour.discipline as unknown[]).length, 0);
      const blob = JSON.stringify(parentStudent.body);
      assert.equal(blob.includes('Corridor push'), false);
      assert.equal(blob.includes('Staff only'), false);
    }

    await postWithSession(
      app,
      hostB,
      `/api/v1/behaviour/incidents/${incidentId}/decide`,
      { outcome: 'Cross school' },
      adminB,
      403,
    );
    const schoolB = await agent()
      .get('/api/v1/behaviour/incidents')
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200);
    assert.equal(
      (schoolB.body.incidents as Array<{ id: string }>).some((i) => i.id === incidentId),
      false,
    );
  },
);
