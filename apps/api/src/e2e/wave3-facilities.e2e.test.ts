import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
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
let hostB: string;
const stamp = Date.now();
const password = 'Wave3-E2E-99!';
const adminEmail = `admin.w3.${stamp}@example.test`;
const adminBEmail = `admin.w3b.${stamp}@example.test`;
const keeperEmail = `keep.w3.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Wave3 E2E A',
    slug: `w3-a-${stamp}`,
    primaryHost: `w3-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Wave3 E2E B',
    slug: `w3-b-${stamp}`,
    primaryHost: `w3-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Wave3 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Wave3 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: keeperEmail,
      password,
      displayName: 'Wave3 Storekeeper',
      roleId: 'storekeeper',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('Wave 3: occupancy, library holds/fines, store pack, no GPS seat cap', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
  const keeper = await loginSession(app, hostA, { email: keeperEmail, password });
  const agent = () => request(app.getHttpServer());

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `Wave3 Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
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
      code: `W3${String(stamp).slice(-4)}`,
      displayName: 'Wave3 Grade',
      educationStage: 'JSS',
      sequenceNo: (stamp % 400) + 30,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'Wave 3A' },
    admin,
    201,
  );
  const classId = klass.body.class.id as string;

  async function pupil(givenName: string, familyName: string, gender: 'male' | 'female') {
    const created = await postWithSession(
      app,
      hostA,
      '/api/v1/students',
      {
        givenName,
        familyName,
        dateOfBirth: '2014-03-03',
        gender,
        academicYearId: yearId,
        classGroupId: classId,
        guardian: {
          givenName: 'Guard',
          familyName,
          relationship: 'mother',
          email: `${givenName.toLowerCase()}.${stamp}@example.test`,
        },
      },
      admin,
      201,
    );
    return created.body.student.id as string;
  }
  const boyA = await pupil('Kofi', 'Hold', 'male');
  const boyB = await pupil('Kwame', 'Wait', 'male');
  const boyC = await pupil('Kojo', 'Seat', 'male');

  const hostel = await postWithSession(
    app,
    hostA,
    '/api/v1/hostels',
    { name: `Wave3 House ${stamp}`, genderFor: 'boys' },
    admin,
    201,
  );
  const hostelId = hostel.body.hostel.id as string;
  await patchWithSession(app, hostA, `/api/v1/hostels/${hostelId}`, { amountKobo: 100000 }, admin, 200);
  const withRoom = await postWithSession(
    app,
    hostA,
    `/api/v1/hostels/${hostelId}/rooms`,
    { name: 'Room 1', beds: 1 },
    admin,
    201,
  );
  const roomId = (withRoom.body.hostel.rooms as Array<{ id: string; name: string }>).find((r) => r.name === 'Room 1')
    ?.id as string;
  assert.ok(roomId, JSON.stringify(withRoom.body));
  await postWithSession(
    app,
    hostA,
    `/api/v1/hostels/${hostelId}/boarders`,
    { studentId: boyA, roomId, academicYearId: yearId, academicTermId: termId },
    admin,
    201,
  );
  const full = await postWithSession(
    app,
    hostA,
    `/api/v1/hostels/${hostelId}/boarders`,
    { studentId: boyB, roomId, academicYearId: yearId, academicTermId: termId },
    admin,
    403,
  );
  assert.equal(full.body.code, 'ROOM_FULL');
  const occ = await agent()
    .get(`/api/v1/hostels/occupancy?academicTermId=${termId}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const room = (occ.body.rooms as Array<{ occupied: number; free: number; beds: number }>).find((r) => r.beds === 1);
  assert.ok(room);
  assert.equal(room.occupied, 1);
  assert.equal(room.free, 0);
  const occB = await agent()
    .get(`/api/v1/hostels/${hostelId}`)
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(403);
  assert.equal(occB.body.code, 'NOT_FOUND');

  const title = await postWithSession(
    app,
    hostA,
    '/api/v1/portal/library/catalog',
    {
      title: `Wave3 Atlas ${stamp}`,
      author: 'Staff',
      category: 'Reference',
      subject: 'Geography',
      copies: [`W3-${String(stamp).slice(-6)}`],
    },
    admin,
    201,
  );
  const titleId = title.body.title.id as string;
  const accession = (title.body.title.copies as Array<{ accession: string }>)[0]?.accession as string;
  await postWithSession(
    app,
    hostA,
    '/api/v1/portal/library/holds',
    { titleId, studentId: boyA },
    admin,
    201,
  );
  const held = await postWithSession(
    app,
    hostA,
    '/api/v1/portal/library/loans',
    {
      title: `Wave3 Atlas ${stamp}`,
      accession,
      studentId: boyB,
      dueOn: '2026-12-01',
    },
    admin,
    403,
  );
  assert.equal(held.body.code, 'LIBRARY_HELD');
  await postWithSession(
    app,
    hostA,
    '/api/v1/portal/library/loans',
    {
      title: `Wave3 Atlas ${stamp}`,
      accession,
      studentId: boyA,
      dueOn: '2026-12-01',
    },
    admin,
    201,
  );
  const loans = await agent()
    .get('/api/v1/portal/library/loans')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const loanId = (loans.body.loans as Array<{ id: string }>)[0]?.id as string;
  const fine = await patchWithSession(
    app,
    hostA,
    `/api/v1/portal/library/loans/${loanId}/fine`,
    { amountKobo: 150000, reason: 'Overdue staff adjustment' },
    admin,
    200,
  );
  assert.equal(fine.body.fine.amountKobo, 150000);

  const ctx = await agent().get('/api/v1/store/context').set('Host', hostA).set('Cookie', admin.cookies).expect(200);
  const uniforms = (ctx.body.categories as Array<{ id: string; name: string; kind: string }>).find(
    (c) => c.kind === 'item' && c.name === 'Uniforms',
  );
  assert.ok(uniforms);
  const loc = await postWithSession(
    app,
    hostA,
    '/api/v1/store/locations',
    { name: 'Uniform cupboard', code: `UC${String(stamp).slice(-4)}` },
    admin,
    201,
  );
  assert.ok(loc.body.location.id);
  const item = await postWithSession(
    app,
    hostA,
    '/api/v1/store/items',
    {
      name: `Wave3 Shirt ${stamp}`,
      categoryId: uniforms.id,
      unit: 'piece',
      sizes: 'M',
    },
    admin,
    201,
  );
  const itemId = item.body.item.id as string;
  const sizeId = (item.body.item.sizes as Array<{ id: string }>)[0]?.id as string;
  await postWithSession(
    app,
    hostA,
    `/api/v1/store/items/${itemId}/receive`,
    { sizeId, qty: 5, unitCostKobo: 1000 },
    admin,
    200,
  );
  const reqn = await postWithSession(
    app,
    hostA,
    '/api/v1/store/requisitions',
    {
      requestedFor: 'department',
      departmentLabel: 'JSS 1',
      locationId: loc.body.location.id,
      lines: [{ itemId, sizeId, qty: 1 }],
    },
    admin,
    201,
  );
  const packed = await postWithSession(
    app,
    hostA,
    `/api/v1/store/requisitions/${reqn.body.requisition.id}/pack`,
    {},
    admin,
    201,
  );
  assert.equal(packed.body.requisition.status, 'packed');
  const pack = await postWithSession(
    app,
    hostA,
    '/api/v1/store/packs',
    { name: `Starter ${stamp}`, lines: [{ itemId, sizeId, qty: 1 }] },
    admin,
    201,
  );
  await postWithSession(
    app,
    hostA,
    `/api/v1/store/packs/${pack.body.pack.id}/issue`,
    { studentId: boyC },
    admin,
    201,
  );
  const wo = await postWithSession(
    app,
    hostA,
    `/api/v1/store/items/${itemId}/write-off`,
    { sizeId, qty: 1, reason: 'Torn' },
    keeper,
    403,
  );
  assert.equal(wo.body.code, 'STORE_FORBIDDEN');
  const locB = await agent()
    .get('/api/v1/store/locations')
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(200);
  assert.ok((locB.body.locations as Array<{ code: string }>).every((l) => l.code !== `UC${String(stamp).slice(-4)}`));

  const vehicle = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/vehicles',
    { plateNumber: `W3-${String(stamp).slice(-5)}`, seatCount: 1 },
    admin,
    201,
  );
  const route = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/routes',
    {
      name: `Wave3 bus ${stamp}`,
      vehicleId: vehicle.body.vehicle.id,
      pickupTime: '06:30',
      dropoffTime: '15:00',
      amountKobo: 100000,
    },
    admin,
    201,
  );
  await postWithSession(
    app,
    hostA,
    `/api/v1/transport/routes/${route.body.route.id}/students`,
    { studentId: boyB, academicYearId: yearId, academicTermId: termId },
    admin,
    201,
  );
  const seat = await postWithSession(
    app,
    hostA,
    `/api/v1/transport/routes/${route.body.route.id}/students`,
    { studentId: boyC, academicYearId: yearId, academicTermId: termId },
    admin,
    403,
  );
  assert.equal(seat.body.code, 'ROUTE_FULL');
  const seats = await agent()
    .get(`/api/v1/transport/occupancy?academicTermId=${termId}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const occRoute = (seats.body.routes as Array<{ id: string; studentCount: number; seatCount: number | null; freeSeats: number | null }>).find(
    (r) => r.id === route.body.route.id,
  );
  assert.ok(occRoute);
  assert.equal(occRoute.studentCount, 1);
  assert.equal(occRoute.freeSeats, 0);
});
