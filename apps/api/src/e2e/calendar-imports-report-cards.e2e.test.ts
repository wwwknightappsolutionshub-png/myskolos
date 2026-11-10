import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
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
const password = 'Cal-Imp-Rc-E2E-99!';
const adminEmail = `admin.cir.${stamp}@example.test`;
const adminBEmail = `admin.b.cir.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Cal Imp RC E2E A',
    slug: `cir-a-${stamp}`,
    primaryHost: `cir-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Cal Imp RC E2E B',
    slug: `cir-b-${stamp}`,
    primaryHost: `cir-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'CIR Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'CIR Admin B' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('holiday hide is reversible, import sample CSV is downloadable, report-card hide stays class-local', {
  timeout: 180000,
}, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });

  const cal = await request(app.getHttpServer())
    .get('/api/v1/calendar')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const holidays = cal.body.holidays as Array<{ code: string; hidden?: boolean }>;
  assert.ok(holidays.length > 0);
  const target = holidays.find((h) => !h.hidden) ?? holidays[0];
  assert.ok(target?.code);

  await postWithSession(
    app,
    hostA,
    '/api/v1/calendar/holidays/hide',
    { holidayCode: target.code },
    admin,
    200,
  );
  const hidden = await request(app.getHttpServer())
    .get('/api/v1/calendar')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const afterHide = (hidden.body.holidays as Array<{ code: string; hidden?: boolean }>).find(
    (h) => h.code === target.code,
  );
  assert.equal(afterHide?.hidden, true);

  await postWithSession(
    app,
    hostA,
    '/api/v1/calendar/holidays/show',
    { holidayCode: target.code },
    admin,
    200,
  );
  const shown = await request(app.getHttpServer())
    .get('/api/v1/calendar')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const afterShow = (shown.body.holidays as Array<{ code: string; hidden?: boolean }>).find(
    (h) => h.code === target.code,
  );
  assert.equal(afterShow?.hidden, false);

  const sample = await request(app.getHttpServer())
    .get('/api/v1/imports/students-template.csv')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const csv = String(sample.text);
  assert.ok(csv.includes('given_name'));
  assert.ok(csv.includes('guardian_relationship'));
  assert.ok(csv.includes('guardian_email'));

  await request(app.getHttpServer())
    .get('/api/v1/imports/students-template.csv')
    .set('Host', hostA)
    .set('Cookie', adminB.cookies)
    .expect(401);

  const emptyYear = await request(app.getHttpServer())
    .get('/api/v1/grades-logbook/classes')
    .query({ academicYearId: '' })
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(emptyYear.body.selectedAcademicYearId, null);
  assert.equal((emptyYear.body.classes as unknown[]).length, 0);

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `CIR ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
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
      code: `CR${String(stamp).slice(-4)}`,
      displayName: 'JSS 1',
      educationStage: 'JSS',
      sequenceNo: (stamp % 800) + 3,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'JSS 1A' },
    admin,
    201,
  );
  const classId = klass.body.class.id as string;
  const subject = await postWithSession(
    app,
    hostA,
    '/api/v1/school/subjects',
    { code: `CIV${String(stamp).slice(-3)}`, name: 'Civic Education' },
    admin,
    201,
  );
  await postWithSession(
    app,
    hostA,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: classId, subjectId: subject.body.subject.id },
    admin,
    201,
  );

  const hiddenBoard = await postWithSession(
    app,
    hostA,
    '/api/v1/report-cards/hidden-subjects',
    {
      classGroupId: classId,
      subjectId: subject.body.subject.id,
      academicTermId: termId,
      scope: 'term',
    },
    admin,
    200,
  );
  assert.equal((hiddenBoard.body.hiddenSubjects as Array<{ subjectId: string }>).length, 1);

  const cross = await request(app.getHttpServer())
    .post('/api/v1/report-cards/hidden-subjects')
    .set('Host', hostB)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', adminB.cookies)
    .set('x-csrf-token', adminB.csrfToken)
    .send({
      classGroupId: classId,
      subjectId: subject.body.subject.id,
      academicTermId: termId,
      scope: 'term',
    });
  assert.ok(cross.status === 403 || cross.status === 404);

  const board = await request(app.getHttpServer())
    .get('/api/v1/report-cards/board')
    .query({ classGroupId: classId, academicTermId: termId })
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(board.body.className, 'JSS 1A');
  assert.equal((board.body.hiddenSubjects as unknown[]).length, 1);

  await postWithSession(
    app,
    hostA,
    '/api/v1/report-cards/hidden-subjects/unhide',
    { classGroupId: classId, subjectId: subject.body.subject.id, academicTermId: termId },
    admin,
    200,
  );
});
