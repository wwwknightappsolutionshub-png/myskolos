import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createSchoolAccount } from '../school-auth.js';
import { createAcademicYearRecord } from '../academics.js';
import { createStaffProfile } from '../staff.js';
import {
  clockStaffIdAttendance,
  issueStaffIdCards,
  listStaffIdRoster,
  resolveStaffIdScan,
} from '../staff-id.js';
import { upsertSchoolProfile } from '../school-setup.js';
import { TenantAccessError } from '../errors.js';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';

let env: TestEnv;

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('staff ID issue embeds QR; admin and self clock; outsider denied; UUID fail-closed', async () => {
  const stamp = Date.now();
  const school = await env.provisioner.provision({
    displayName: `SID School ${stamp}`,
    slug: `sid-${stamp}`,
    primaryHost: `sid-${stamp}.test.localhost`,
  });

  const admin = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `admin.sid.${stamp}@example.test`,
      password: 'Correct-Horse-Admin-99!',
      displayName: 'Admin SID',
      roleId: 'school_admin',
    }),
  );

  await env.connections.withTenantClient(school, (client) =>
    upsertSchoolProfile(client, admin.id, {
      displayName: `SID Academy ${stamp}`,
      phone: '08012345678',
      email: `office.sid.${stamp}@example.test`,
      countryCode: 'NG',
    }),
  );

  const teacherAcc = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `teacher.sid.${stamp}@example.test`,
      password: 'Correct-Horse-Teach-99!',
      displayName: 'Teacher SID',
      roleId: 'teacher',
    }),
  );

  const outsider = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `out.sid.${stamp}@example.test`,
      password: 'Correct-Horse-Out-99!',
      displayName: 'Outsider',
      roleId: 'teacher',
    }),
  );

  const ctx = await env.connections.withTenantClient(school, async (client) => {
    const year = await createAcademicYearRecord(client, admin.id, {
      name: `SID ${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
      status: 'active',
    });
    const staff = await createStaffProfile(client, admin.id, {
      accountId: teacherAcc.id,
      givenName: 'Chidi',
      familyName: `Sid${stamp}`,
      jobTitle: 'Form teacher',
    });
    return { year, staff };
  });

  await assert.rejects(
    () =>
      env.connections.withTenantClient(school, (client) =>
        listStaffIdRoster(client, { academicYearId: 'not-a-uuid' }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'VALIDATION_ERROR',
  );

  const issued = await env.connections.withTenantClient(school, (client) =>
    issueStaffIdCards(client, admin.id, {
      academicYearId: ctx.year.id,
      staffIds: [ctx.staff.id],
    }),
  );
  assert.equal(issued.issued, 1);
  assert.ok(issued.cards[0]?.qrToken);
  assert.match(issued.cards[0]?.cardNumber ?? '', /^SID-\d{4}-\d{5}$/);

  const roster = await env.connections.withTenantClient(school, (client) =>
    listStaffIdRoster(client, { academicYearId: ctx.year.id }),
  );
  const row = roster.rows.find((r) => r.staffId === ctx.staff.id);
  assert.ok(row?.qrToken);
  assert.equal(row?.cardIssued, true);
  assert.equal(row?.roleLabel, 'Form teacher');

  const anon = await env.connections.withTenantClient(school, (client) =>
    resolveStaffIdScan(client, row!.qrToken!, null),
  );
  assert.equal(anon.givenName, 'Chidi');
  assert.equal(anon.viewer.canClockAttendance, false);
  assert.equal(anon.photoDocumentId, null);

  const asSelf = await env.connections.withTenantClient(school, (client) =>
    resolveStaffIdScan(client, row!.qrToken!, teacherAcc.id),
  );
  assert.equal(asSelf.viewer.canClockAttendance, true);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(school, (client) =>
        clockStaffIdAttendance(client, outsider.id, row!.qrToken!, 'in'),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CLOCK_DENIED',
  );

  const clockIn = await env.connections.withTenantClient(school, (client) =>
    clockStaffIdAttendance(client, teacherAcc.id, row!.qrToken!, 'in'),
  );
  assert.equal(clockIn.action, 'in');
  assert.ok(clockIn.clockedInAt);

  const clockOut = await env.connections.withTenantClient(school, (client) =>
    clockStaffIdAttendance(client, admin.id, row!.qrToken!, 'out'),
  );
  assert.equal(clockOut.action, 'out');
  assert.ok(clockOut.clockedOutAt);

  const after = await env.connections.withTenantClient(school, (client) =>
    resolveStaffIdScan(client, row!.qrToken!, admin.id),
  );
  assert.ok(after.attendance.clockedInAt);
  assert.ok(after.attendance.clockedOutAt);
});
