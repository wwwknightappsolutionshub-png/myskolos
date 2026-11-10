import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import {
  GL_ACCOUNTS,
  TenantAccessError,
  createSchoolAccount,
  postBalancedJournal,
} from '@myskolos/db';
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
let hostB: string;
let tenantAId: string;
const stamp = Date.now();
const password = 'L2-Chart-E2E-99!';
const adminEmail = `admin.l2.${stamp}@example.test`;
const adminBEmail = `admin.l2b.${stamp}@example.test`;
const teacherEmail = `teach.l2.${stamp}@example.test`;
const bursarEmail = `bursar.l2.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L2 Chart A',
    slug: `l2-a-${stamp}`,
    primaryHost: `l2-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L2 Chart B',
    slug: `l2-b-${stamp}`,
    primaryHost: `l2-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  tenantAId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L2 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L2 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'L2 Teacher',
      roleId: 'teacher',
    });
    await createSchoolAccount(client, {
      email: bursarEmail,
      password,
      displayName: 'L2 Bursar',
      roleId: 'bursar',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L2 chart: seed, create, cycle, teacher deny, School B isolation, posted post fail-closed',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const bursar = await loginSession(app, hostA, { email: bursarEmail, password });
    const agent = () => request(app.getHttpServer());

    const listed = await agent()
      .get('/api/v1/accounting/chart')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const seeded = listed.body.accounts as Array<{ id: string; code: string; system: boolean }>;
    assert.equal(seeded.filter((a) => a.system).length, 7);
    assert.ok(seeded.some((a) => a.code === '1000'));
    assert.ok(seeded.some((a) => a.code === '4105'));

    const bursarList = await agent()
      .get('/api/v1/accounting/chart')
      .set('Host', hostA)
      .set('Cookie', bursar.cookies)
      .expect(200);
    assert.ok((bursarList.body.accounts as unknown[]).length >= 7);

    await agent()
      .get('/api/v1/accounting/chart')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(403);

    const parent = await postWithSession(
      app,
      hostA,
      '/api/v1/accounting/chart',
      { code: '6900', name: 'Other operating', type: 'expense' },
      admin,
      201,
    );
    const parentId = parent.body.account.id as string;
    const child = await postWithSession(
      app,
      hostA,
      '/api/v1/accounting/chart',
      { code: '6901', name: 'Utilities', type: 'expense', parentId },
      admin,
      201,
    );
    const childId = child.body.account.id as string;
    assert.equal(child.body.account.parentId, parentId);

    const cycle = await patchWithSession(
      app,
      hostA,
      `/api/v1/accounting/chart/${parentId}`,
      { parentId: childId },
      admin,
      403,
    );
    assert.equal(cycle.body.code, 'CHART_CYCLE');

    const dup = await postWithSession(
      app,
      hostA,
      '/api/v1/accounting/chart',
      { code: '1000', name: 'Dup cash', type: 'asset' },
      admin,
      403,
    );
    assert.equal(dup.body.code, 'CHART_CODE_DUPLICATE');

    const badType = await postWithSession(
      app,
      hostA,
      '/api/v1/accounting/chart',
      { code: '9999', name: 'Bad type', type: 'revenue' },
      admin,
      403,
    );
    assert.equal(badType.body.code, 'CHART_TYPE_INVALID');

    const cash = seeded.find((a) => a.code === '1000');
    assert.ok(cash);
    const immutable = await patchWithSession(
      app,
      hostA,
      `/api/v1/accounting/chart/${cash.id}`,
      { code: '1999' },
      admin,
      403,
    );
    assert.equal(immutable.body.code, 'CHART_CODE_IMMUTABLE');

    await postWithSession(
      app,
      hostA,
      '/api/v1/accounting/chart',
      { code: '6900', name: 'Teacher write', type: 'expense' },
      teacher,
      403,
    );

    const schoolB = await agent()
      .get('/api/v1/accounting/chart')
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200);
    assert.equal(
      (schoolB.body.accounts as Array<{ id: string }>).some((a) => a.id === parentId),
      false,
    );
    await patchWithSession(
      app,
      hostB,
      `/api/v1/accounting/chart/${parentId}`,
      { name: 'Hijack' },
      adminB,
      403,
    );

    const renamed = await patchWithSession(
      app,
      hostA,
      `/api/v1/accounting/chart/${parentId}`,
      { name: 'Other operating costs' },
      admin,
      200,
    );
    assert.equal(renamed.body.account.name, 'Other operating costs');

    await postWithSession(
      app,
      hostA,
      `/api/v1/accounting/chart/${parentId}/deactivate`,
      {},
      admin,
      200,
    );
    await postWithSession(
      app,
      hostA,
      `/api/v1/accounting/chart/${parentId}/activate`,
      {},
      admin,
      200,
    );

    const cashDeact = await postWithSession(
      app,
      hostA,
      `/api/v1/accounting/chart/${cash.id}/deactivate`,
      {},
      admin,
      200,
    );
    assert.equal(cashDeact.body.account.active, false);

    const tenantA = await env.registry.getById(tenantAId);
    assert.ok(tenantA);
    const me = await agent()
      .get('/api/v1/auth/me')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const actorId = String(me.body.accountId ?? me.body.account?.id ?? '');
    assert.ok(actorId);
    await assert.rejects(
      () =>
        env.connections.withTenantClient(tenantA, (c) =>
          postBalancedJournal(c, actorId, {
            occurredOn: '2026-11-07',
            sourceType: 'payment',
            sourceId: '11111111-1111-4111-8111-111111111111',
            narration: 'Inactive cash must fail closed',
            lines: [
              { account: GL_ACCOUNTS.cash, debitKobo: 100 },
              { account: GL_ACCOUNTS.feesReceivable, creditKobo: 100 },
            ],
          }),
        ),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'CHART_ACCOUNT_INACTIVE',
    );

    await postWithSession(
      app,
      hostA,
      `/api/v1/accounting/chart/${cash.id}/activate`,
      {},
      admin,
      200,
    );
  },
);
