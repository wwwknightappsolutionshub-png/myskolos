import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, newId } from '@myskolos/db';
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
let tenantId: string;
let parentAccountId = '';
let adminAccountId = '';
let teacherAccountId = '';
let officerAccountId = '';
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const stamp = Date.now();
const password = 'Medics-E2E-99!';
const adminEmail = `admin.md.${stamp}@example.test`;
const teacherEmail = `teacher.md.${stamp}@example.test`;
const officerEmail = `officer.md.${stamp}@example.test`;
const parentEmail = `parent.md.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Medics E2E A',
    slug: `md-a-${stamp}`,
    primaryHost: `md-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  tenantId = a.id;
  app = await createHttpApp();
  const boot = await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Medics Admin' },
    201,
  );
  adminAccountId = String(boot.body.accountId ?? boot.body.account?.id ?? '');
  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const teacherAcc = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Medics Teacher',
      roleId: 'teacher',
    });
    teacherAccountId = teacherAcc.id;
    const officerAcc = await createSchoolAccount(client, {
      email: officerEmail,
      password,
      displayName: 'Health Officer',
      roleId: 'health_officer',
    });
    officerAccountId = officerAcc.id;
    const parent = await createSchoolAccount(client, {
      email: parentEmail,
      password,
      displayName: 'Medics Parent',
      roleId: 'parent',
    });
    parentAccountId = parent.id;
    if (!adminAccountId) {
      const row = await client.query(`SELECT id FROM school_accounts WHERE email = $1`, [adminEmail]);
      adminAccountId = String(row.rows[0]?.id ?? '');
    }
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('medics: health profile, incident, admin-only discipline, parent portal ACL', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const officer = await loginSession(app, hostA, { email: officerEmail, password });
  const parent = await loginSession(app, hostA, { email: parentEmail, password });
  await disableSchoolQuietHours(app, hostA, admin);

  const parentCtx = await request(app.getHttpServer())
    .get('/api/v1/medics/context')
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(403);
  assert.equal(parentCtx.body.code, 'MEDICS_FORBIDDEN');

  const officerCtx = await request(app.getHttpServer())
    .get('/api/v1/medics/context')
    .set('Host', hostA)
    .set('Cookie', officer.cookies)
    .expect(200);
  assert.equal(officerCtx.body.caps.canWriteHealth, true);
  assert.equal(officerCtx.body.caps.canApproveDiscipline, false);

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `MD ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    admin,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const grade = await postWithSession(
    app,
    hostA,
    '/api/v1/school/grade-levels',
    {
      code: `jss1md${String(stamp).slice(-6)}`,
      displayName: 'JSS 1',
      educationStage: 'JSS',
      sequenceNo: (stamp % 700) + 31,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'JSS 1M' },
    admin,
    201,
  );
  const pupil = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Ada',
      familyName: 'Okeke',
      dateOfBirth: '2014-03-03',
      gender: 'female',
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Parent',
        familyName: 'Okeke',
        relationship: 'mother',
        email: `g.md.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const studentId = pupil.body.student.id as string;

  const other = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Other',
      familyName: 'Child',
      dateOfBirth: '2014-04-04',
      gender: 'male',
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Other',
        familyName: 'Adult',
        relationship: 'father',
        email: `g.md.o.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const otherId = other.body.student.id as string;

  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const guardianId = newId();
    await client.query(
      `INSERT INTO guardians (id, given_name, family_name, email, account_id, created_by)
       VALUES ($1,'Parent','Okeke',$2,$3,$4)`,
      [guardianId, parentEmail, parentAccountId, adminAccountId],
    );
    await client.query(
      `INSERT INTO student_guardian_links (id, student_id, guardian_id, relationship, created_by)
       VALUES ($1,$2,$3,'mother',$4)`,
      [newId(), studentId, guardianId, adminAccountId],
    );
  });

  const teacherHealth = await postWithSession(
    app,
    hostA,
    `/api/v1/medics/health/${studentId}`,
    { bloodGroup: 'O+', allergies: 'Peanuts', notesStaff: 'staff secret', notesParent: 'carry inhaler' },
    teacher,
    403,
  );
  assert.equal(teacherHealth.body.code, 'MEDICS_FORBIDDEN');

  await postWithSession(
    app,
    hostA,
    `/api/v1/medics/health/${studentId}`,
    { bloodGroup: 'O+', allergies: 'Peanuts', notesStaff: 'staff secret', notesParent: 'carry inhaler' },
    officer,
    200,
  );

  const roster = await request(app.getHttpServer())
    .get('/api/v1/medics/health-roster')
    .set('Host', hostA)
    .set('Cookie', officer.cookies)
    .expect(200);
  assert.ok((roster.body.students as Array<{ id: string }>).some((s) => s.id === studentId));

  const teacherView = await request(app.getHttpServer())
    .get(`/api/v1/medics/health/${studentId}`)
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal(teacherView.body.profile.limited, true);
  assert.equal(teacherView.body.profile.allergies, 'Peanuts');
  assert.equal(teacherView.body.profile.notesStaff, '');

  const portal = await request(app.getHttpServer())
    .get(`/api/v1/medics/portal/${studentId}`)
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  assert.equal(portal.body.profile.allergies, 'Peanuts');
  assert.equal(portal.body.profile.notesParent, 'carry inhaler');
  assert.equal(portal.body.profile.notesStaff, undefined);

  await request(app.getHttpServer())
    .get(`/api/v1/medics/portal/${otherId}`)
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(403);

  const incident = await postWithSession(
    app,
    hostA,
    '/api/v1/medics/behaviour/incidents',
    {
      happenedOn: '2026-11-02',
      title: 'Fight in corridor',
      body: 'Two students pushed each other after assembly.',
      studentIds: [studentId],
    },
    teacher,
    201,
  );
  assert.equal((incident.body.incidents as unknown[]).length >= 1, true);

  const proposed = await postWithSession(
    app,
    hostA,
    `/api/v1/students/${studentId}/discipline-actions`,
    { actionType: 'detention', reasonStaffOnly: 'Repeated corridor fight' },
    teacher,
    201,
  );
  const actionId = proposed.body.action.id as string;

  const officerDecide = await postWithSession(
    app,
    hostA,
    `/api/v1/medics/discipline/${actionId}/decide`,
    { decision: 'approved' },
    officer,
    403,
  );
  assert.equal(officerDecide.body.code, 'MEDICS_FORBIDDEN');

  await postWithSession(
    app,
    hostA,
    `/api/v1/medics/discipline/${actionId}/decide`,
    { decision: 'approved' },
    admin,
    200,
  );

  const sickbay = await request(app.getHttpServer())
    .post('/api/v1/medics/sickbay')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', officer.cookies)
    .set('x-csrf-token', officer.csrfToken)
    .field('studentId', studentId)
    .field('visitedOn', '2026-11-02')
    .field('visitedAt', '09:15')
    .field('reason', 'Headache')
    .field('actionTaken', 'Rest and water')
    .field('sentHome', 'false')
    .field('medicines', JSON.stringify(['Paracetamol']))
    .field('shareWithParent', 'true')
    .expect(201);
  assert.equal((sickbay.body.visits as unknown[]).length >= 1, true);

  const parentPortal = await request(app.getHttpServer())
    .get(`/api/v1/medics/portal/${studentId}`)
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  assert.equal((parentPortal.body.sickbay as unknown[]).length >= 1, true);

  await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Form', familyName: 'Teacher', accountId: teacherAccountId, jobTitle: 'Form teacher' },
    admin,
    201,
  );
  await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Clinic', familyName: 'Officer', accountId: officerAccountId, jobTitle: 'Health officer' },
    admin,
    201,
  );
  await env.connections.withTenantClient(tenantA, async (client) => {
    const staff = await client.query(`SELECT id FROM staff_profiles WHERE account_id = $1`, [teacherAccountId]);
    await client.query(
      `INSERT INTO form_teacher_assignments (id, staff_profile_id, class_group_id, academic_year_id, starts_on, status, created_by)
       VALUES ($1,$2,$3,$4,'2026-09-01','active',$5)`,
      [newId(), staff.rows[0].id, klass.body.class.id, yearId, adminAccountId],
    );
  });

  await postWithSession(
    app,
    hostA,
    `/api/v1/medics/health/${studentId}/vaccinations`,
    { vaccineName: 'Tetanus', givenOn: '2026-01-10' },
    officer,
    201,
  );

  const cards = await request(app.getHttpServer())
    .get('/api/v1/medics/cards')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.ok((cards.body.cards as Array<{ studentId: string; allergies: string }>).some((c) => c.studentId === studentId && c.allergies === 'Peanuts'));

  const vaccines = await request(app.getHttpServer())
    .get('/api/v1/medics/vaccinations')
    .set('Host', hostA)
    .set('Cookie', officer.cookies)
    .expect(200);
  assert.ok((vaccines.body.vaccinations as Array<{ vaccineName: string }>).some((v) => v.vaccineName === 'Tetanus'));

  await postWithSession(
    app,
    hostA,
    '/api/v1/medics/stock',
    { name: 'Paracetamol', unit: 'tablet', quantity: 5 },
    teacher,
    403,
  );

  const stock = await postWithSession(
    app,
    hostA,
    '/api/v1/medics/stock',
    { name: 'Paracetamol', unit: 'tablet', quantity: 5 },
    officer,
    201,
  );
  assert.equal((stock.body.items as Array<{ name: string; quantity: number }>)[0]?.quantity, 5);

  await request(app.getHttpServer())
    .post('/api/v1/medics/sickbay')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', officer.cookies)
    .set('x-csrf-token', officer.csrfToken)
    .field('studentId', studentId)
    .field('visitedOn', '2026-11-03')
    .field('visitedAt', '11:00')
    .field('reason', 'Fever')
    .field('actionTaken', 'Rest')
    .field('sentHome', 'true')
    .field('medicines', JSON.stringify(['Paracetamol']))
    .field('shareWithParent', 'true')
    .expect(201);

  const afterStock = await request(app.getHttpServer())
    .get('/api/v1/medics/stock')
    .set('Host', hostA)
    .set('Cookie', officer.cookies)
    .expect(200);
  assert.equal((afterStock.body.items as Array<{ quantity: number }>)[0]?.quantity, 4);

  await postWithSession(
    app,
    hostA,
    '/api/v1/medics/excuses',
    { studentId, startsOn: '2026-11-04', endsOn: '2026-11-06', reason: 'Recovering from fever' },
    teacher,
    403,
  );

  const excuse = await postWithSession(
    app,
    hostA,
    '/api/v1/medics/excuses',
    { studentId, startsOn: '2026-11-04', endsOn: '2026-11-06', reason: 'Recovering from fever' },
    officer,
    201,
  );
  const excuseId = (excuse.body.excuses as Array<{ id: string; status: string }>).find((e) => e.status === 'active')
    ?.id;
  assert.ok(excuseId);
  await postWithSession(app, hostA, `/api/v1/medics/excuses/${excuseId}/return`, {}, officer, 200);

  const teacherNotes = await request(app.getHttpServer())
    .get('/api/v1/notifications')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  const titles = (teacherNotes.body.notifications as Array<{ title: string }>).map((n) => n.title);
  assert.ok(titles.some((t) => /Sent home from sickbay/i.test(t)));
  assert.ok(titles.some((t) => /PE \/ games excuse/i.test(t)));
  assert.ok(titles.some((t) => /Return to class/i.test(t)));

  const hostels = await request(app.getHttpServer())
    .get('/api/v1/hostels')
    .set('Host', hostA)
    .set('Cookie', officer.cookies)
    .expect(200);
  assert.ok(Array.isArray(hostels.body.hostels));

  const hostelWrite = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels',
    { name: 'Clinic House', genderFor: 'boys' },
    officer,
    403,
  );
  assert.equal(hostelWrite.body.code, 'HOSTEL_FORBIDDEN');

  await request(app.getHttpServer())
    .get('/api/v1/hostels/boarders')
    .set('Host', hostA)
    .set('Cookie', officer.cookies)
    .expect(200);

  const transport = await request(app.getHttpServer())
    .get('/api/v1/transport/today')
    .set('Host', hostA)
    .set('Cookie', officer.cookies);
  assert.equal(transport.status, 403);

  const photo = await request(app.getHttpServer())
    .post('/api/v1/portal/staff/photo')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', officer.cookies)
    .set('x-csrf-token', officer.csrfToken)
    .attach('file', PNG_1X1, { filename: 'officer.png', contentType: 'image/png' })
    .expect(200);
  assert.ok(photo.body.photoDocumentId);

  await request(app.getHttpServer())
    .get('/api/v1/medics/cards')
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(403);
});
