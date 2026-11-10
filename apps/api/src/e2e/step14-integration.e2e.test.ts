import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import {
  createSchoolAccount,
  createStaffProfile,
  substitutionCalendarToday,
  substitutionWeekdayFromIsoDate,
} from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  loginSession,
  postUnsafe,
  postWithSession,
  patchWithSession,
  putWithSession,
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
const password = 'L14-Int-E2E-99!';
const adminEmail = `admin.l14.${stamp}@example.test`;
const adminBEmail = `admin.l14b.${stamp}@example.test`;
const plannedEmail = `plan.l14.${stamp}@example.test`;
const coverEmail = `cover.l14.${stamp}@example.test`;
const otherEmail = `other.l14.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L14 Int A',
    slug: `l14-a-${stamp}`,
    primaryHost: `l14-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L14 Int B',
    slug: `l14-b-${stamp}`,
    primaryHost: `l14-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L14 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L14 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const planned = await createSchoolAccount(client, {
      email: plannedEmail,
      password,
      displayName: 'Planned Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, planned.id, {
      givenName: 'Planned',
      familyName: 'Teacher',
      accountId: planned.id,
    });
    const cover = await createSchoolAccount(client, {
      email: coverEmail,
      password,
      displayName: 'Cover Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, cover.id, {
      givenName: 'Cover',
      familyName: 'Teacher',
      accountId: cover.id,
    });
    await createSchoolAccount(client, {
      email: otherEmail,
      password,
      displayName: 'Other Teacher',
      roleId: 'teacher',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'Step 14: library fine posts fee charge; cover teacher marks subject register',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const cover = await loginSession(app, hostA, { email: coverEmail, password });
    const other = await loginSession(app, hostA, { email: otherEmail, password });
    const agent = () => request(app.getHttpServer());

    const year = await postWithSession(
      app,
      hostA,
      '/api/v1/school/academic-years',
      { name: `L14 Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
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
        code: `L14${String(stamp).slice(-4)}`,
        displayName: 'L14 Grade',
        educationStage: 'JSS',
        sequenceNo: (stamp % 80) + 20,
      },
      admin,
      201,
    );
    const klass = await postWithSession(
      app,
      hostA,
      '/api/v1/school/classes',
      { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'L14 A' },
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
        familyName: 'Fine',
        dateOfBirth: '2014-03-03',
        gender: 'female',
        academicYearId: yearId,
        classGroupId: classId,
        guardian: {
          givenName: 'Guard',
          familyName: 'Fine',
          relationship: 'mother',
          email: `guard.l14.${stamp}@example.test`,
        },
      },
      admin,
      201,
    );
    const studentId = student.body.student.id as string;

    const title = await postWithSession(
      app,
      hostA,
      '/api/v1/portal/library/catalog',
      {
        title: `L14 Atlas ${stamp}`,
        author: 'Staff',
        category: 'Reference',
        subject: 'Geography',
        copies: [`L14-${String(stamp).slice(-6)}`],
      },
      admin,
      201,
    );
    const accession = (title.body.title.copies as Array<{ accession: string }>)[0]?.accession as string;
    const issued = await postWithSession(
      app,
      hostA,
      '/api/v1/portal/library/loans',
      {
        title: `L14 Atlas ${stamp}`,
        accession,
        studentId,
        dueOn: '2026-12-01',
      },
      admin,
      201,
    );
    const loanId = issued.body.loan.id as string;
    const fined = await patchWithSession(
      app,
      hostA,
      `/api/v1/portal/library/loans/${loanId}/fine`,
      { amountKobo: 25000, reason: 'Overdue atlas' },
      admin,
      200,
    );
    assert.equal(fined.body.fine.chargeStatus, 'pending');
    assert.ok(fined.body.fine.chargeId);
    const chargeId = fined.body.fine.chargeId as string;
    const again = await patchWithSession(
      app,
      hostA,
      `/api/v1/portal/library/loans/${loanId}/fine`,
      { amountKobo: 25000, reason: 'Same amount again' },
      admin,
      200,
    );
    assert.equal(again.body.fine.chargeId, chargeId);
    const charges = await agent()
      .get(`/api/v1/ledger/charges?academicTermId=${termId}&classGroupId=${classId}`)
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const billed = (charges.body.charges as Array<{ id: string; amountKobo: number; name: string }>).find(
      (c) => c.id === chargeId,
    );
    assert.ok(billed);
    assert.equal(billed.amountKobo, 25000);
    assert.match(billed.name, /Library fine/);
    await agent()
      .get(`/api/v1/ledger/charges?academicTermId=${termId}&classGroupId=${classId}`)
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200)
      .then((res) => {
        assert.equal(
          (res.body.charges as Array<{ id: string }>).some((c) => c.id === chargeId),
          false,
        );
      });

    const subject = await postWithSession(
      app,
      hostA,
      '/api/v1/school/subjects',
      { code: `L14${String(stamp).slice(-4)}`, name: 'English' },
      admin,
      201,
    );
    const subjectId = subject.body.subject.id as string;
    const offering = await postWithSession(
      app,
      hostA,
      '/api/v1/school/class-subject-offerings',
      { classGroupId: classId, subjectId },
      admin,
      201,
    );
    const offeringId = offering.body.offering.id as string;
    const staffList = await agent()
      .get('/api/v1/staff')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const plannedStaff = (
      staffList.body.staff as Array<{ id: string; givenName: string }>
    ).find((s) => s.givenName === 'Planned');
    const coverStaff = (
      staffList.body.staff as Array<{ id: string; givenName: string }>
    ).find((s) => s.givenName === 'Cover');
    assert.ok(plannedStaff);
    assert.ok(coverStaff);
    await postWithSession(
      app,
      hostA,
      '/api/v1/teaching-assignments',
      {
        staffProfileId: plannedStaff.id,
        classSubjectOfferingId: offeringId,
        startsOn: '2026-09-01',
      },
      admin,
      201,
    );
    await patchWithSession(
      app,
      hostA,
      '/api/v1/performance/settings',
      { subjectPeriodAttendance: true },
      admin,
      200,
    );
    const today = substitutionCalendarToday();
    const weekday = substitutionWeekdayFromIsoDate(today);
    await putWithSession(
      app,
      hostA,
      '/api/v1/timesheet/bell-schedule',
      {
        weekDays: [1, 2, 3, 4, 5, 6, 7],
        periods: [{ name: 'Period 1', kind: 'lesson', startsAt: '08:00', endsAt: '08:40' }],
      },
      admin,
      200,
    );
    const bell = await agent()
      .get('/api/v1/timesheet/bell-schedule')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const periodId = (bell.body.schedule.periods as Array<{ id: string }>)[0]?.id;
    assert.ok(periodId);
    const tt = await postWithSession(
      app,
      hostA,
      '/api/v1/timesheet/timetable',
      { classGroupId: classId, academicYearId: yearId, mode: 'empty' },
      admin,
      201,
    );
    await putWithSession(
      app,
      hostA,
      `/api/v1/timesheet/timetable/${tt.body.timetable.id}/slots`,
      {
        bellPeriodId: periodId,
        weekday,
        subjectId,
        staffProfileId: plannedStaff.id,
      },
      admin,
      200,
    );
    const loaded = await agent()
      .get(`/api/v1/timesheet/timetable?classGroupId=${classId}&academicYearId=${yearId}`)
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const slot = (
      loaded.body.active.slots as Array<{ id: string; weekday: number; bellPeriodId: string }>
    ).find((s) => s.weekday === weekday && s.bellPeriodId === periodId);
    assert.ok(slot);
    await postWithSession(
      app,
      hostA,
      '/api/v1/timetable/substitutions',
      {
        slotId: slot.id,
        onDate: today,
        coverStaffProfileId: coverStaff.id,
        reason: 'Cover for register',
      },
      admin,
      201,
    );
    const coverOfferings = await agent()
      .get('/api/v1/attendance/subject-period/offerings')
      .set('Host', hostA)
      .set('Cookie', cover.cookies)
      .expect(200);
    assert.ok(
      (coverOfferings.body.offerings as Array<{ offeringId: string }>).some((o) => o.offeringId === offeringId),
    );
    const marked = await putWithSession(
      app,
      hostA,
      '/api/v1/attendance/subject-period/sessions',
      {
        offeringId,
        date: today,
        records: [{ studentId, status: 'present' }],
      },
      cover,
      200,
    );
    assert.equal(marked.body.register.pupils[0].status, 'present');
    const denied = await putWithSession(
      app,
      hostA,
      '/api/v1/attendance/subject-period/sessions',
      {
        offeringId,
        date: today,
        records: [{ studentId, status: 'absent' }],
      },
      other,
      403,
    );
    assert.equal(denied.body.code, 'ASSESSMENT_SCOPE_REQUIRED');
  },
);
