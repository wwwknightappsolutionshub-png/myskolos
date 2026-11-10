import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, newId } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  disableSchoolQuietHours,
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
let tenantId: string;
const stamp = Date.now();
const password = 'Family-Req-E2E-99!';
const adminEmail = `admin.fr.${stamp}@example.test`;
const teacherEmail = `teacher.fr.${stamp}@example.test`;
const librarianEmail = `lib.fr.${stamp}@example.test`;
const parentEmail = `parent.fr.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Family Req E2E A',
    slug: `fr-a-${stamp}`,
    primaryHost: `fr-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  tenantId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Family Admin' },
    201,
  );
  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Form Teacher',
      roleId: 'teacher',
    });
    await createSchoolAccount(client, {
      email: librarianEmail,
      password,
      displayName: 'Librarian',
      roleId: 'librarian',
    });
    await createSchoolAccount(client, {
      email: parentEmail,
      password,
      displayName: 'Family Parent',
      roleId: 'parent',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('family leave and library requests notify staff and stay tenant-bound', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const librarian = await loginSession(app, hostA, { email: librarianEmail, password });
  const parent = await loginSession(app, hostA, { email: parentEmail, password });
  await disableSchoolQuietHours(app, hostA, admin);

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `FR ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    admin,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const grade = await postWithSession(
    app,
    hostA,
    '/api/v1/school/grade-levels',
    {
      code: `FR${String(stamp).slice(-4)}`,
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
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'JSS 1F' },
    admin,
    201,
  );
  const classId = klass.body.class.id as string;
  const child = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Ada',
      familyName: 'AcceptPortal',
      dateOfBirth: '2014-02-02',
      gender: 'female',
      academicYearId: yearId,
      classGroupId: classId,
      guardian: {
        givenName: 'Parent',
        familyName: 'AcceptPortal',
        relationship: 'mother',
        email: `g.fr.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const studentId = child.body.student.id as string;
  const other = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Other',
      familyName: 'Child',
      dateOfBirth: '2014-03-03',
      gender: 'male',
      academicYearId: yearId,
      classGroupId: classId,
      guardian: {
        givenName: 'Other',
        familyName: 'Guard',
        relationship: 'father',
        email: `g2.fr.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const otherId = other.body.student.id as string;

  const staffList = await request(app.getHttpServer())
    .get('/api/v1/staff')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const teacherAccount = (
    staffList.body.teacherAccounts as Array<{ id: string; email: string }>
  ).find((a) => a.email === teacherEmail);
  assert.ok(teacherAccount);
  const formStaff = await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Form', familyName: 'Teacher', accountId: teacherAccount.id },
    admin,
    201,
  );
  await postWithSession(
    app,
    hostA,
    '/api/v1/form-teacher-assignments',
    {
      staffProfileId: formStaff.body.staff.id,
      classGroupId: classId,
      startsOn: '2026-09-01',
    },
    admin,
    201,
  );

  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  const parentBody = parent.body as { accountId?: string; account?: { id?: string } };
  const parentAccountId = String(parentBody.accountId ?? parentBody.account?.id ?? '');
  await env.connections.withTenantClient(tenantA, async (client) => {
    let accountId = parentAccountId;
    if (!accountId) {
      const row = await client.query(`SELECT id FROM school_accounts WHERE email_normalized = $1`, [
        parentEmail.toLowerCase(),
      ]);
      const found = row.rows[0];
      assert.ok(found, 'parent school account missing');
      accountId = String(found.id);
    }
    const linked = await client.query(
      `SELECT g.id
       FROM guardians g
       JOIN student_guardian_links l ON l.guardian_id = g.id
       WHERE l.student_id = $1
       LIMIT 1`,
      [studentId],
    );
    if (linked.rows[0]) {
      await client.query(`UPDATE guardians SET account_id = $1 WHERE id = $2`, [
        accountId,
        String(linked.rows[0].id),
      ]);
    } else {
      const guardianId = newId();
      await client.query(
        `INSERT INTO guardians (id, given_name, family_name, email, account_id, created_by)
         VALUES ($1,'Parent','AcceptPortal',$2,$3,$4)`,
        [guardianId, parentEmail, accountId, accountId],
      );
      await client.query(
        `INSERT INTO student_guardian_links (id, student_id, guardian_id, relationship, created_by)
         VALUES ($1,$2,$3,'mother',$4)`,
        [newId(), studentId, guardianId, accountId],
      );
    }
  });

  await postWithSession(
    app,
    hostA,
    `/api/v1/portal/children/${otherId}/exeats`,
    { leaveOn: '2026-11-10', leaveAt: '14:00', comments: 'Should fail' },
    parent,
    403,
  );

  const leave = await postWithSession(
    app,
    hostA,
    `/api/v1/portal/children/${studentId}/exeats`,
    { leaveOn: '2026-11-10', leaveAt: '14:30', comments: 'Clinic visit' },
    parent,
    201,
  );
  assert.equal(leave.body.request.leaveOn, '2026-11-10');
  assert.ok((leave.body.notifications.inApp as number) >= 1);

  const adminNotes = await request(app.getHttpServer())
    .get('/api/v1/notifications')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const adminTitles = (adminNotes.body.notifications as Array<{ title: string }>).map((n) => n.title);
  assert.ok(adminTitles.some((t) => /Leave \/ exeat/i.test(t)));

  const teacherNotes = await request(app.getHttpServer())
    .get('/api/v1/notifications')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  const teacherTitles = (teacherNotes.body.notifications as Array<{ title: string }>).map((n) => n.title);
  assert.ok(teacherTitles.some((t) => /Leave \/ exeat/i.test(t)));

  const titleId = newId();
  await env.connections.withTenantClient(tenantA, async (client) => {
    await client.query(
      `INSERT INTO library_titles (id, title, author, category, subject)
       VALUES ($1,'Things Fall Apart','Chinua Achebe','Fiction','English')`,
      [titleId],
    );
  });

  const catalogDenied = await request(app.getHttpServer())
    .get(`/api/v1/portal/children/${otherId}/library-catalog`)
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(403);
  void catalogDenied;

  const catalog = await request(app.getHttpServer())
    .get(`/api/v1/portal/children/${studentId}/library-catalog`)
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  assert.equal(
    (catalog.body.titles as Array<{ id: string }>).some((row) => row.id === titleId),
    true,
  );

  const loan = await postWithSession(
    app,
    hostA,
    `/api/v1/portal/children/${studentId}/library-requests`,
    {
      titleId,
      title: 'Things Fall Apart',
      loanOn: '2026-11-10',
      returnOn: '2026-11-24',
      comments: 'Class reader',
    },
    parent,
    201,
  );
  const requestId = loan.body.request.id as string;
  assert.equal(loan.body.request.status, 'open');

  await request(app.getHttpServer())
    .get('/api/v1/portal/library/requests')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(403);

  const listed = await request(app.getHttpServer())
    .get('/api/v1/portal/library/requests')
    .set('Host', hostA)
    .set('Cookie', librarian.cookies)
    .expect(200);
  assert.equal(
    (listed.body.requests as Array<{ id: string }>).some((row) => row.id === requestId),
    true,
  );

  const staffCatalog = await request(app.getHttpServer())
    .get('/api/v1/portal/library/catalog')
    .set('Host', hostA)
    .set('Cookie', librarian.cookies)
    .expect(200);
  assert.ok(Array.isArray(staffCatalog.body.titles));
  assert.ok((staffCatalog.body.titles as Array<{ id: string }>).some((t) => t.id === titleId));

  await request(app.getHttpServer())
    .get('/api/v1/portal/library/catalog')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(403);

  const addedTitle = `Added Title ${stamp}`;
  const addedAcc = `ACC-ADD-${stamp}`;
  await postWithSession(
    app,
    hostA,
    '/api/v1/portal/library/catalog',
    {
      title: addedTitle,
      author: 'Lab Author',
      category: 'Fiction',
      subject: 'English',
      copies: [addedAcc],
    },
    teacher,
    403,
  );
  const created = await postWithSession(
    app,
    hostA,
    '/api/v1/portal/library/catalog',
    {
      title: addedTitle,
      author: 'Lab Author',
      category: 'Fiction',
      subject: 'English',
      copies: [addedAcc],
    },
    librarian,
    201,
  );
  assert.equal(created.body.title.title, addedTitle);
  assert.equal(created.body.title.copyCount, 1);

  const catalogAfterAdd = await request(app.getHttpServer())
    .get('/api/v1/portal/library/catalog')
    .set('Host', hostA)
    .set('Cookie', librarian.cookies)
    .expect(200);
  assert.ok(
    (catalogAfterAdd.body.titles as Array<{ title: string }>).some((t) => t.title === addedTitle),
  );

  const openLoans = await request(app.getHttpServer())
    .get('/api/v1/portal/library/loans')
    .set('Host', hostA)
    .set('Cookie', librarian.cookies)
    .expect(200);
  assert.ok(Array.isArray(openLoans.body.loans));

  await patchWithSession(
    app,
    hostA,
    `/api/v1/portal/library/requests/${requestId}`,
    { status: 'accepted' },
    librarian,
    200,
  );

  const tools = await request(app.getHttpServer())
    .get(`/api/v1/portal/children/${studentId}/tools`)
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  const reqs = tools.body.tools.libraryRequests as Array<{ id: string; status: string }>;
  assert.equal(reqs.find((row) => row.id === requestId)?.status, 'accepted');

  const parentNotes = await request(app.getHttpServer())
    .get('/api/v1/notifications')
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  const parentTitles = (parentNotes.body.notifications as Array<{ title: string }>).map((n) => n.title);
  assert.ok(parentTitles.some((t) => /Library loan accepted/i.test(t)));

  await postWithSession(
    app,
    hostA,
    `/api/v1/portal/children/${studentId}/leave`,
    { startsOn: '2026-11-11', endsOn: '2026-11-12', reason: 'Hostel only' },
    parent,
    403,
  );
});
