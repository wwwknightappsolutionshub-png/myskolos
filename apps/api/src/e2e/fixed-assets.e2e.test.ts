import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, createStaffProfile } from '@myskolos/db';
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
let teacherAccountId: string;
const stamp = Date.now();
const password = 'L6-Ast-E2E-99!';
const adminEmail = `admin.l6.${stamp}@example.test`;
const adminBEmail = `admin.l6b.${stamp}@example.test`;
const teacherEmail = `teach.l6.${stamp}@example.test`;
const keeperEmail = `keep.l6.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L6 Assets A',
    slug: `l6-a-${stamp}`,
    primaryHost: `l6-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L6 Assets B',
    slug: `l6-b-${stamp}`,
    primaryHost: `l6-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L6 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L6 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const teacher = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Asset Teacher',
      roleId: 'teacher',
    });
    teacherAccountId = teacher.id;
    await createStaffProfile(client, teacher.id, {
      givenName: 'Asset',
      familyName: 'Teacher',
      accountId: teacher.id,
    });
    await createSchoolAccount(client, {
      email: keeperEmail,
      password,
      displayName: 'Asset Keeper',
      roleId: 'storekeeper',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L6 fixed assets: register, allocate, dispose, isolation',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const keeper = await loginSession(app, hostA, { email: keeperEmail, password });
    const agent = () => request(app.getHttpServer());

    await agent().get('/api/v1/store/assets').set('Host', hostA).expect(401);

    const teacherList = await agent()
      .get('/api/v1/store/assets')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(403);
    assert.equal(teacherList.body.code, 'STORE_FORBIDDEN');

    const ctx = await agent()
      .get('/api/v1/store/context')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const assetCat = (ctx.body.categories as Array<{ id: string; name: string; kind: string }>).find(
      (c) => c.kind === 'asset' && c.name === 'Computers & ICT',
    );
    assert.ok(assetCat);

    const tag = `L6/ICT/${String(stamp).slice(-6)}`;
    const created = await postWithSession(
      app,
      hostA,
      '/api/v1/store/assets',
      {
        tagNumber: tag,
        categoryId: assetCat.id,
        description: 'Classroom projector',
        location: 'ICT room',
        custodianType: 'none',
        condition: 'good',
        status: 'in_use',
        serialNumber: `SN-${stamp}`,
      },
      admin,
      201,
    );
    const assetId = created.body.asset.id as string;
    assert.equal(created.body.asset.tagNumber, tag);

    const dup = await postWithSession(
      app,
      hostA,
      '/api/v1/store/assets',
      {
        tagNumber: tag,
        categoryId: assetCat.id,
        description: 'Duplicate tag',
        custodianType: 'none',
        condition: 'good',
        status: 'in_store',
      },
      admin,
      403,
    );
    assert.equal(dup.body.code, 'STORE_TAG_IN_USE');

    const allocated = await postWithSession(
      app,
      hostA,
      `/api/v1/store/assets/${assetId}/allocate`,
      { custodianType: 'staff', staffAccountId: teacherAccountId, location: 'JSS 1' },
      admin,
      200,
    );
    assert.equal(allocated.body.asset.custodianType, 'staff');
    assert.equal(allocated.body.asset.location, 'JSS 1');

    const keeperAlloc = await postWithSession(
      app,
      hostA,
      `/api/v1/store/assets/${assetId}/allocate`,
      { custodianType: 'none' },
      keeper,
      403,
    );
    assert.equal(keeperAlloc.body.code, 'STORE_FORBIDDEN');

    await patchWithSession(
      app,
      hostA,
      `/api/v1/store/assets/${assetId}`,
      { condition: 'fair', status: 'in_use' },
      admin,
      200,
    );

    const detail = await agent()
      .get(`/api/v1/store/assets/${assetId}`)
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.ok((detail.body.history as Array<{ action: string }>).some((h) => h.action === 'register'));
    assert.ok((detail.body.history as Array<{ action: string }>).some((h) => h.action === 'allocate'));

    const disposed = await postWithSession(
      app,
      hostA,
      `/api/v1/store/assets/${assetId}/dispose`,
      { reason: 'Beyond economical repair', disposedOn: '2026-11-07' },
      admin,
      200,
    );
    assert.equal(disposed.body.asset.status, 'disposed');
    assert.ok(disposed.body.disposal);
    assert.ok((disposed.body.history as Array<{ action: string }>).some((h) => h.action === 'dispose'));

    const stillThere = await agent()
      .get(`/api/v1/store/assets/${assetId}`)
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.equal(stillThere.body.asset.status, 'disposed');

    const liveList = await agent()
      .get('/api/v1/store/assets')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.equal(
      (liveList.body.assets as Array<{ id: string }>).some((a) => a.id === assetId),
      false,
    );

    const disposedList = await agent()
      .get('/api/v1/store/assets?status=disposed')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    assert.equal(
      (disposedList.body.assets as Array<{ id: string }>).some((a) => a.id === assetId),
      true,
    );

    const afterDispose = await postWithSession(
      app,
      hostA,
      `/api/v1/store/assets/${assetId}/allocate`,
      { custodianType: 'none' },
      admin,
      403,
    );
    assert.equal(afterDispose.body.code, 'ASSET_DISPOSED');

    await postWithSession(
      app,
      hostB,
      `/api/v1/store/assets/${assetId}/dispose`,
      { reason: 'Cross school', disposedOn: '2026-11-07' },
      adminB,
      403,
    );
    const schoolB = await agent()
      .get('/api/v1/store/assets')
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200);
    assert.equal(
      (schoolB.body.assets as Array<{ id: string }>).some((a) => a.id === assetId),
      false,
    );
  },
);
