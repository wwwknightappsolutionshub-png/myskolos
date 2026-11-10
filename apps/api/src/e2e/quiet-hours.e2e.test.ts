import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, createStaffProfile } from '@myskolos/db';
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
let tenantAId: string;
const stamp = Date.now();
const password = 'L10-Qh-E2E-99!';
const adminEmail = `admin.l10.${stamp}@example.test`;
const adminBEmail = `admin.l10b.${stamp}@example.test`;
const teacherEmail = `teach.l10.${stamp}@example.test`;
const studentEmail = `student.l10.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L10 Quiet A',
    slug: `l10-a-${stamp}`,
    primaryHost: `l10-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L10 Quiet B',
    slug: `l10-b-${stamp}`,
    primaryHost: `l10-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  tenantAId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L10 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L10 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const teacher = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Quiet Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, teacher.id, {
      givenName: 'Quiet',
      familyName: 'Teacher',
      accountId: teacher.id,
    });
    await createSchoolAccount(client, {
      email: studentEmail,
      password,
      displayName: 'L10 Student',
      roleId: 'student',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L10 quiet hours: persist, defer, release, urgent, leave event, isolation',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const student = await loginSession(app, hostA, { email: studentEmail, password });
    const agent = () => request(app.getHttpServer());

    await agent().get('/api/v1/notifications/quiet-hours').set('Host', hostA).expect(401);
    await agent()
      .get('/api/v1/notifications/quiet-hours')
      .set('Host', 'no-such-l10.test.localhost')
      .expect(401);

    const loaded = await agent()
      .get('/api/v1/notifications/quiet-hours')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.equal(loaded.body.timeZone, 'Africa/Lagos');
    assert.equal(loaded.body.policyId, 'myskolos.quiet-hours.v1');
    assert.equal(loaded.body.startsAt, '21:00');
    assert.equal(loaded.body.endsAt, '06:00');

    const invalid = await patchWithSession(
      app,
      hostA,
      '/api/v1/notifications/quiet-hours',
      { startsAt: '21:00', endsAt: '21:00' },
      admin,
      403,
    );
    assert.equal(invalid.body.code, 'VALIDATION_ERROR');

    const teacherSchool = await agent()
      .get('/api/v1/school/control-centre/quiet-hours')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(403);
    assert.equal(teacherSchool.body.code, 'ROLE_REQUIRED');

    await patchWithSession(
      app,
      hostA,
      '/api/v1/school/control-centre/quiet-hours',
      { enabled: true, startsAt: '00:00', endsAt: '23:59' },
      admin,
      200,
    );

    const teacherOwn = await patchWithSession(
      app,
      hostA,
      '/api/v1/notifications/quiet-hours',
      { enabled: true, startsAt: '00:00', endsAt: '23:59' },
      teacher,
      200,
    );
    assert.equal(teacherOwn.body.source, 'account');
    assert.equal(teacherOwn.body.enabled, true);

    const type = await postWithSession(
      app,
      hostA,
      '/api/v1/hr/leave/types',
      { code: `QH${String(stamp).slice(-4)}`, name: 'Quiet annual', entitlementDaysPerYear: 10 },
      admin,
      201,
    );
    const applied = await postWithSession(
      app,
      hostA,
      '/api/v1/hr/leave/requests',
      {
        leaveTypeId: type.body.type.id,
        startsOn: '2026-11-20',
        endsOn: '2026-11-21',
        reason: 'Quiet hours must not delay the leave row',
      },
      teacher,
      201,
    );
    assert.equal(applied.body.request.status, 'pending');

    const adminInbox = await agent()
      .get('/api/v1/notifications')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.equal(
      (adminInbox.body.notifications as Array<{ href?: string }>).some((n) => n.href === '/app/hr-leave'),
      false,
    );
    const adminQh = await agent()
      .get('/api/v1/notifications/quiet-hours')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.ok(adminQh.body.deferredCount >= 1);

    const broadcast = await postWithSession(
      app,
      hostA,
      '/api/v1/notifications/broadcast',
      { title: 'Evening note', body: 'Should wait', audience: 'staff' },
      admin,
      201,
    );
    assert.ok(broadcast.body.recipientCount >= 1);

    const teacherInboxDeferred = await agent()
      .get('/api/v1/notifications')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(200);
    assert.equal(
      (teacherInboxDeferred.body.notifications as Array<{ title?: string }>).some(
        (n) => n.title === 'Evening note',
      ),
      false,
    );

    const teacherUrgent = await postWithSession(
      app,
      hostA,
      '/api/v1/notifications/broadcast',
      { title: 'Teacher urgent', body: 'Denied', audience: 'staff', urgent: true },
      teacher,
      403,
    );
    assert.equal(teacherUrgent.body.code, 'QUIET_HOURS_URGENT_FORBIDDEN');

    const urgent = await postWithSession(
      app,
      hostA,
      '/api/v1/notifications/broadcast',
      { title: 'Urgent staff ping', body: 'Bypass quiet hours', audience: 'staff', urgent: true },
      admin,
      201,
    );
    assert.ok(urgent.body.recipientCount >= 1);
    const teacherInboxUrgent = await agent()
      .get('/api/v1/notifications')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(200);
    assert.equal(
      (teacherInboxUrgent.body.notifications as Array<{ title?: string }>).some(
        (n) => n.title === 'Urgent staff ping',
      ),
      true,
    );

    const studentRelease = await postWithSession(
      app,
      hostA,
      '/api/v1/notifications/quiet-hours/release',
      {},
      student,
      403,
    );
    assert.equal(studentRelease.body.code, 'QUIET_HOURS_ADMIN_REQUIRED');

    await patchWithSession(
      app,
      hostA,
      '/api/v1/school/control-centre/quiet-hours',
      { enabled: false },
      admin,
      200,
    );
    const adminInboxAfterDisable = await agent()
      .get('/api/v1/notifications')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.equal(
      (adminInboxAfterDisable.body.notifications as Array<{ href?: string }>).some(
        (n) => n.href === '/app/hr-leave',
      ),
      true,
    );

    const stillHeld = await agent()
      .get('/api/v1/notifications')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(200);
    assert.equal(
      (stillHeld.body.notifications as Array<{ title?: string }>).some((n) => n.title === 'Evening note'),
      false,
    );

    const tenantA = await env.registry.getById(tenantAId);
    assert.ok(tenantA);
    await env.connections.withTenantClient(tenantA, async (c) => {
      await c.query(
        `UPDATE in_app_notifications SET available_at = now() - interval '1 minute' WHERE status = 'deferred'`,
      );
    });

    const released = await postWithSession(
      app,
      hostA,
      '/api/v1/notifications/quiet-hours/release',
      {},
      admin,
      200,
    );
    assert.ok(released.body.inAppReleased >= 1);
    const again = await postWithSession(
      app,
      hostA,
      '/api/v1/notifications/quiet-hours/release',
      {},
      admin,
      200,
    );
    assert.equal(again.body.inAppReleased, 0);

    const teacherInboxAfter = await agent()
      .get('/api/v1/notifications')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(200);
    assert.equal(
      (teacherInboxAfter.body.notifications as Array<{ title?: string }>).some(
        (n) => n.title === 'Evening note',
      ),
      true,
    );

    await patchWithSession(
      app,
      hostA,
      '/api/v1/notifications/quiet-hours',
      { enabled: false },
      teacher,
      200,
    );

    const schoolB = await agent()
      .get('/api/v1/school/control-centre/quiet-hours')
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200);
    assert.equal(schoolB.body.startsAt, '21:00');
    assert.notEqual(schoolB.body.tenantId, loaded.body.tenantId);

    await patchWithSession(
      app,
      hostB,
      '/api/v1/school/control-centre/quiet-hours',
      { enabled: false, startsAt: '22:00', endsAt: '07:00' },
      admin,
      401,
    );

    await agent().get('/api/v1/hr/admin').set('Host', hostA).set('Cookie', admin.cookies).expect(404);
  },
);
