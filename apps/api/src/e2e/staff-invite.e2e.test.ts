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
const password = 'Staff-Invite-E2E-99!';
const adminEmail = `admin.sie.${stamp}@example.test`;
const teacherEmail = `teacher.sie.${stamp}@example.test`;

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
    displayName: 'Staff Invite E2E A',
    slug: `sie-a-${stamp}`,
    primaryHost: `sie-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Staff Invite E2E B',
    slug: `sie-b-${stamp}`,
    primaryHost: `sie-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();

  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'SIE Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: `admin.b.sie.${stamp}@example.test`, password, displayName: 'SIE Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'SIE Teacher',
      roleId: 'teacher',
    }),
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('staff invite HTTP: admin-only, default directory, consume once, isolate tenants', async () => {
  const sessionA = await loginSession(app, hostA, { email: adminEmail, password });
  const sessionB = await loginSession(app, hostB, {
    email: `admin.b.sie.${stamp}@example.test`,
    password,
  });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });

  const listed = await request(app.getHttpServer())
    .get('/api/v1/staff')
    .set('Host', hostA)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.ok(Array.isArray(listed.body.members));
  assert.ok(listed.body.members.some((m: { roleId: string }) => m.roleId === 'school_admin'));
  assert.ok(listed.body.inviteRoles.some((r: { id: string }) => r.id === 'teacher'));

  await postWithSession(
    app,
    hostA,
    '/api/v1/staff/invitations',
    { email: `x.sie.${stamp}@example.test`, role: 'teacher' },
    teacher,
    403,
  );

  const invited = await postWithSession(
    app,
    hostA,
    '/api/v1/staff/invitations',
    {
      email: `ope.sie.${stamp}@example.test`,
      role: 'teacher',
      givenName: 'ope',
      familyName: 'iyanu',
      monthlySalaryNaira: 150000,
    },
    sessionA,
    201,
  );
  const token = invited.body.invitation.acceptToken as string;
  assert.ok(token);
  assert.ok(invited.body.invitation.staffProfileId);
  assert.ok(invited.body.email?.status);
  assert.ok(String(invited.body.invitation.acceptPath).startsWith('/staff/invitations/'));

  const direct = await postWithSession(
    app,
    hostA,
    '/api/v1/staff/invitations',
    {
      email: `direct.sie.${stamp}@example.test`,
      role: 'librarian',
      fullName: 'Chioma Eze',
      phoneWhatsapp: '+2348012345678',
      addressLine: '12 School Road, Lagos',
    },
    sessionA,
    201,
  );
  assert.ok(direct.body.invitation.staffProfileId);
  assert.equal(direct.body.invitation.roleId, 'librarian');

  const afterInvite = await request(app.getHttpServer())
    .get('/api/v1/staff')
    .set('Host', hostA)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  const pending = afterInvite.body.members.find(
    (m: { email: string }) => m.email === `ope.sie.${stamp}@example.test`,
  );
  assert.equal(pending.status, 'invited');

  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/staff-invite/consume',
    { token, newPassword: 'Teacher-Activate-99!' },
    401,
  );

  const consumed = await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/staff-invite/consume',
    { token, newPassword: 'Teacher-Activate-99!' },
    200,
  );
  assert.equal(consumed.body.next, '/app');

  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/staff-invite/consume',
    { token, newPassword: 'Teacher-Activate-99!' },
    401,
  );

  const afterAccept = await request(app.getHttpServer())
    .get('/api/v1/staff')
    .set('Host', hostA)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  const active = afterAccept.body.members.find(
    (m: { email: string }) => m.email === `ope.sie.${stamp}@example.test`,
  );
  assert.equal(active.status, 'active');
  assert.ok(active.staffProfileId);

  const hr = await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Local', familyName: 'Record', jobTitle: 'Librarian' },
    sessionA,
    201,
  );
  assert.ok(hr.body.staff.staffNumber);

  const withHr = await request(app.getHttpServer())
    .get('/api/v1/staff')
    .set('Host', hostA)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.ok(
    withHr.body.members.some(
      (m: { staffProfileId: string; status: string }) =>
        m.staffProfileId === hr.body.staff.id && m.status === 'hr_only',
    ),
  );

  await request(app.getHttpServer())
    .get('/api/v1/staff')
    .set('Host', hostB)
    .set('Cookie', sessionB.cookies)
    .expect(200)
    .then((res) => {
      assert.equal(
        res.body.members.some((m: { email: string }) => m.email === `ope.sie.${stamp}@example.test`),
        false,
      );
    });
});
