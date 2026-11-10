import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount } from '@myskolos/db';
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
const stamp = Date.now();
const password = 'Transport-E2E-99!';
const adminEmail = `admin.tr.${stamp}@example.test`;
const driverEmail = `driver.tr.${stamp}@example.test`;
const teacherEmail = `teacher.tr.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  process.env.FILE_SCANNER = 'test_fixture';
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Transport E2E A',
    slug: `tr-a-${stamp}`,
    primaryHost: `tr-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Transport Admin' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: driverEmail,
      password,
      displayName: 'Route Driver',
      roleId: 'driver',
    });
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Plain Teacher',
      roleId: 'teacher',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('transport module: vehicles, routes, calendar, fee, SOS, fail-closed scan and delete', async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const driver = await loginSession(app, hostA, { email: driverEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });

  const teacherCtx = await request(app.getHttpServer())
    .get('/api/v1/transport/context')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(403);
  assert.equal(teacherCtx.body.code, 'TRANSPORT_FORBIDDEN');

  const ctx = await request(app.getHttpServer())
    .get('/api/v1/transport/context')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(ctx.body.caps.admin, true);
  assert.equal(ctx.body.sos.adminPhoneConfigured, false);

  const nextService = '2027-03-15';
  const vehicle = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/vehicles',
    {
      plateNumber: `TR-${String(stamp).slice(-5)}`,
      seatCount: 18,
      description: 'Yellow bus',
      nextServiceOn: nextService,
    },
    admin,
    201,
  );
  const vehicleId = vehicle.body.vehicle.id as string;

  const cal = await request(app.getHttpServer())
    .get('/api/v1/calendar')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(
    (cal.body.events as Array<{ eventDate: string }>).some((e) => e.eventDate.startsWith(nextService)),
  );

  const driverDenied = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/vehicles',
    { plateNumber: 'NOPE-1', seatCount: 4 },
    driver,
    403,
  );
  assert.equal(driverDenied.body.code, 'TRANSPORT_FORBIDDEN');

  const driverAccountId = String(driver.body.accountId);
  const createdDriver = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/drivers',
    {
      staffAccountId: driverAccountId,
      fullName: 'Route Driver',
      licenseNumber: 'LIC-1',
      licenseExpiry: '2027-12-01',
      whatsappNumber: '08030001111',
    },
    admin,
    201,
  );
  const transportDriverId = createdDriver.body.driver.id as string;

  const badDriver = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/drivers',
    { fullName: '99-not-a-name', email: 'not-an-email', whatsappNumber: 'abc' },
    admin,
    403,
  );
  assert.equal(badDriver.body.code, 'VALIDATION_ERROR');

  const invitedDriver = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/drivers',
    {
      fullName: 'Ada Okeke',
      email: `ada.driver.${stamp}@example.test`,
      whatsappNumber: `0803${String(stamp).slice(-7)}`,
      licenseNumber: `LIC-22-${String(stamp).slice(-6)}`,
      licenseExpiry: '2028-01-15',
    },
    admin,
    201,
  );
  assert.ok(invitedDriver.body.driver.id);
  assert.equal(invitedDriver.body.passwordSetup.email, `ada.driver.${stamp}@example.test`);
  assert.equal(
    String(invitedDriver.body.driver.whatsappNumber).replace(/\s/g, ''),
    `+234803${String(stamp).slice(-7)}`,
  );

  const route = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/routes',
    {
      name: 'North loop',
      vehicleId,
      driverId: transportDriverId,
      pickupTime: '06:30',
      dropoffTime: '15:45',
      stops: [{ name: 'Gate A' }, { name: 'Campus' }],
    },
    admin,
    201,
  );
  const routeId = route.body.route.id as string;
  assert.equal(route.body.route.stops.length, 2);

  const named = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/routes',
    { name: 'Name only loop' },
    admin,
    201,
  );
  assert.equal(named.body.route.vehicleId, null);

  await patchWithSession(
    app,
    hostA,
    `/api/v1/transport/routes/${routeId}`,
    { amountKobo: 2500000 },
    admin,
    200,
  );

  const vehicleList = await request(app.getHttpServer())
    .get('/api/v1/transport/vehicles')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const listed = (vehicleList.body.vehicles as Array<{ plateNumber: string; status: string }>).find(
    (v) => v.plateNumber.includes(String(stamp).slice(-5)),
  );
  assert.ok(listed);
  assert.equal(listed.status, 'off_road');

  const clocked = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/drivers/me/clock',
    { kind: 'clock_in' },
    driver,
    201,
  );
  assert.equal(clocked.body.driver.status, 'on_road');

  const today = await request(app.getHttpServer())
    .get('/api/v1/transport/today')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok((today.body.routes as unknown[]).length >= 1);

  const csv = await request(app.getHttpServer())
    .get('/api/v1/transport/today/export?format=csv')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(csv.headers['content-type']), /csv/);

  await postWithSession(
    app,
    hostA,
    '/api/v1/transport/fee',
    { amountKobo: 2500000 },
    admin,
    201,
  );

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `TR ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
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
      code: `TR${String(stamp).slice(-4)}`,
      displayName: 'JSS 1',
      educationStage: 'JSS',
      sequenceNo: (stamp % 700) + 3,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    {
      academicYearId: yearId,
      gradeLevelId: grade.body.gradeLevel.id,
      name: 'JSS 1T',
    },
    admin,
    201,
  );
  const student = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Rider',
      familyName: 'One',
      dateOfBirth: '2014-02-02',
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Guard',
        familyName: 'One',
        relationship: 'mother',
        email: `guard.tr.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const studentId = student.body.student.id as string;
  await postWithSession(
    app,
    hostA,
    `/api/v1/transport/routes/${routeId}/students`,
    {
      studentId,
      academicYearId: yearId,
      academicTermId: termId,
    },
    admin,
    201,
  );

  const blockedDelete = await request(app.getHttpServer())
    .delete(`/api/v1/transport/routes/${routeId}`)
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .expect(403);
  assert.equal(blockedDelete.body.code, 'ROUTE_HAS_STUDENTS');

  const scan = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/scans',
    {
      qrToken: 'not-a-valid-issued-token-xx',
      scanDate: '2026-09-10',
      clientEventId: `evt-${stamp}`,
    },
    admin,
    403,
  );
  assert.equal(scan.body.code, 'CARD_NOT_FOUND');

  const sos = await postWithSession(app, hostA, '/api/v1/transport/sos', {}, admin, 201);
  assert.equal(sos.body.smsStatus, 'blocked_no_admin_phone');

  const incident = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/incidents',
    {
      title: 'Near miss',
      location: 'Gate A',
      incidentDate: '2026-09-10',
      incidentTime: '07:15',
      fatalityCode: 'none',
      supportNeeds: 'None',
      otherComments: 'Checked the gate camera.',
    },
    admin,
    201,
  );
  assert.ok(incident.body.incident.id);

  const maps = await request(app.getHttpServer())
    .get('/api/v1/transport/maps')
    .set('Host', hostA)
    .set('Cookie', driver.cookies)
    .expect(200);
  assert.match(String(maps.body.mapsUrl), /maps\.google/);

  const assigned = await postWithSession(
    app,
    hostA,
    `/api/v1/transport/drivers/${invitedDriver.body.driver.id}/assign-route`,
    { routeId: named.body.route.id },
    admin,
    201,
  );
  assert.equal(assigned.body.driver.routeId, named.body.route.id);

  const vehicleClash = await patchWithSession(
    app,
    hostA,
    `/api/v1/transport/routes/${named.body.route.id}`,
    { vehicleId },
    admin,
    403,
  );
  assert.equal(vehicleClash.body.code, 'VEHICLE_IN_USE');

  const driverClash = await patchWithSession(
    app,
    hostA,
    `/api/v1/transport/routes/${named.body.route.id}`,
    { driverId: transportDriverId },
    admin,
    403,
  );
  assert.equal(driverClash.body.code, 'DRIVER_HAS_ROUTE');

  const vehicleB = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/vehicles',
    { plateNumber: `TB-${String(stamp).slice(-5)}`, seatCount: 12 },
    admin,
    201,
  );
  const vehicleBId = vehicleB.body.vehicle.id as string;
  const withVehicle = await postWithSession(
    app,
    hostA,
    `/api/v1/transport/drivers/${invitedDriver.body.driver.id}/assign-vehicle`,
    { vehicleId: vehicleBId },
    admin,
    200,
  );
  assert.equal(withVehicle.body.driver.routeId, named.body.route.id);
  const cleared = await postWithSession(
    app,
    hostA,
    `/api/v1/transport/drivers/${invitedDriver.body.driver.id}/assign-vehicle`,
    { vehicleId: null },
    admin,
    200,
  );
  assert.equal(cleared.body.driver.plateNumber, null);

  const stopsSaved = await postWithSession(
    app,
    hostA,
    `/api/v1/transport/routes/${named.body.route.id}/stops`,
    { stops: [{ name: 'Ikeja', pickupTime: '06:40' }, { name: 'Campus', pickupTime: '07:10' }] },
    admin,
    201,
  );
  assert.equal(stopsSaved.body.route.stops[0].pickupTime, '06:40');

  const unknown = await postUnsafe(
    app,
    hostA,
    '/api/v1/transport/gate/identify',
    { kind: 'driver', phone: '08039999999' },
    403,
  );
  assert.equal(unknown.body.code, 'GATE_UNKNOWN');

  const identified = await postUnsafe(
    app,
    hostA,
    '/api/v1/transport/gate/identify',
    { kind: 'driver', phone: '08030001111' },
    200,
  );
  assert.equal(identified.body.displayName, 'Route Driver');
  assert.equal(identified.body.signedInToday, true);

  const signedOut = await postUnsafe(
    app,
    hostA,
    '/api/v1/transport/gate/clock',
    { token: identified.body.token, kind: 'clock_out' },
    200,
  );
  assert.equal(signedOut.body.kind, 'clock_out');

  const parent = await postUnsafe(app, hostA, '/api/v1/transport/gate/identify', { kind: 'parent' }, 200);
  const parentEvent = await postUnsafe(
    app,
    hostA,
    '/api/v1/transport/gate/student',
    { token: parent.body.token, studentName: 'Rider One', action: 'onboard' },
    200,
  );
  assert.equal(parentEvent.body.studentName, 'Rider One');
  assert.equal(parentEvent.body.action, 'onboard');
});
