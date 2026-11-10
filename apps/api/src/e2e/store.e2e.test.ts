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
let tenantId: string;
const stamp = Date.now();
const password = 'Store-E2E-99!';
const adminEmail = `admin.st.${stamp}@example.test`;
const keeperEmail = `keep.st.${stamp}@example.test`;
const teacherEmail = `teach.st.${stamp}@example.test`;
const parentEmail = `parent.st.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Store E2E A',
    slug: `st-a-${stamp}`,
    primaryHost: `st-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  tenantId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Store Admin' },
    201,
  );
  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const keeper = await createSchoolAccount(client, {
      email: keeperEmail,
      password,
      displayName: 'Store Keeper',
      roleId: 'storekeeper',
    });
    await createStaffProfile(client, keeper.id, {
      givenName: 'Store',
      familyName: 'Keeper',
      accountId: keeper.id,
    });
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Store Teacher',
      roleId: 'teacher',
    });
    await createSchoolAccount(client, {
      email: parentEmail,
      password,
      displayName: 'Store Parent',
      roleId: 'parent',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('store: item stock, fail-closed qty, sell charge, counts, assets ACL', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const keeper = await loginSession(app, hostA, { email: keeperEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const parent = await loginSession(app, hostA, { email: parentEmail, password });

  const teacherCtx = await request(app.getHttpServer())
    .get('/api/v1/store/context')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(403);
  assert.equal(teacherCtx.body.code, 'STORE_FORBIDDEN');

  const ctx = await request(app.getHttpServer())
    .get('/api/v1/store/context')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const uniforms = (ctx.body.categories as Array<{ id: string; name: string; kind: string }>).find(
    (c) => c.kind === 'item' && c.name === 'Uniforms',
  );
  assert.ok(uniforms);

  const emptyCount = await postWithSession(app, hostA, '/api/v1/store/counts', {}, keeper, 403);
  assert.equal(emptyCount.body.code, 'STORE_COUNT_EMPTY');

  const parentListOff = await request(app.getHttpServer())
    .get('/api/v1/store/price-list')
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  assert.equal(parentListOff.body.enabled, false);

  const created = await postWithSession(
    app,
    hostA,
    '/api/v1/store/items',
    {
      name: 'School Blazer',
      categoryId: uniforms.id,
      code: `BLZ${String(stamp).slice(-4)}`,
      unit: 'piece',
      reorderQty: 2,
      sellingPriceKobo: 500000,
      sizes: 'Size 8, Size 9',
    },
    admin,
    201,
  );
  const itemId = created.body.item.id as string;
  const size8 = (created.body.item.sizes as Array<{ id: string; label: string }>).find((s) => s.label === 'Size 8');
  assert.ok(size8);

  await postWithSession(
    app,
    hostA,
    `/api/v1/store/items/${itemId}/issue`,
    { sizeId: size8.id, qty: 1, issuedTo: 'department', departmentLabel: 'Science' },
    admin,
    403,
  );

  await postWithSession(
    app,
    hostA,
    `/api/v1/store/items/${itemId}/receive`,
    { sizeId: size8.id, qty: 4, unitCostKobo: 200000, supplier: 'Kaduna Textiles', deliveryNote: 'DN-88' },
    admin,
    200,
  );
  const day = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  const fromDay = day(-1);
  const toDay = day(1);
  const afterReceive = await request(app.getHttpServer())
    .get(`/api/v1/store/reports?from=${fromDay}&to=${toDay}`)
    .set('Host', hostA)
    .set('Cookie', keeper.cookies)
    .expect(200);
  const received = (afterReceive.body.movements as Array<{ kind: string; supplier?: string; deliveryNote?: string }>).find(
    (m) => m.kind === 'receive',
  );
  assert.equal(received?.supplier, 'Kaduna Textiles');
  assert.equal(received?.deliveryNote, 'DN-88');

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `ST ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    admin,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-terms',
    {
      academicYearId: yearId,
      name: 'First Term',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
      sequenceNo: 1,
    },
    admin,
    201,
  );
  const grade = await postWithSession(
    app,
    hostA,
    '/api/v1/school/grade-levels',
    {
      code: `ST${String(stamp).slice(-4)}`,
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
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'JSS 1S' },
    admin,
    201,
  );
  const pupil = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Store',
      familyName: 'Buyer',
      dateOfBirth: '2014-03-03',
      gender: 'male',
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Guard',
        familyName: 'Buyer',
        relationship: 'father',
        email: `g.st.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const studentId = pupil.body.student.id as string;

  const sold = await postWithSession(
    app,
    hostA,
    `/api/v1/store/items/${itemId}/sell`,
    { sizeId: size8.id, qty: 1, studentId },
    keeper,
    200,
  );
  assert.ok(sold.body.ledgerChargeId);
  assert.equal(sold.body.billedKobo, 500000);
  assert.equal(sold.body.item.qty, 3);

  const wo = await postWithSession(
    app,
    hostA,
    `/api/v1/store/items/${itemId}/write-off`,
    { sizeId: size8.id, qty: 1, reason: 'Damaged by rain' },
    keeper,
    403,
  );
  assert.equal(wo.body.code, 'STORE_FORBIDDEN');

  await postWithSession(
    app,
    hostA,
    `/api/v1/store/items/${itemId}/write-off`,
    { sizeId: size8.id, qty: 1, reason: 'Damaged by rain' },
    admin,
    200,
  );

  const count = await postWithSession(app, hostA, '/api/v1/store/counts', {}, keeper, 201);
  const countId = count.body.count.id as string;
  const line = (count.body.count.lines as Array<{ id: string; inStock: number; sizeLabel: string }>).find(
    (l) => l.sizeLabel === 'Size 8',
  );
  assert.ok(line);
  assert.equal(line.inStock, 2);
  await patchWithSession(
    app,
    hostA,
    `/api/v1/store/counts/${countId}/lines`,
    {
      lines: (count.body.count.lines as Array<{ id: string; inStock: number }>).map((l) => ({
        lineId: l.id,
        physicalQty: l.id === line.id ? 1 : l.inStock,
        comment: '',
      })),
    },
    keeper,
    200,
  );
  const patched = await request(app.getHttpServer())
    .get(`/api/v1/store/counts/${countId}`)
    .set('Host', hostA)
    .set('Cookie', keeper.cookies)
    .expect(200);
  const diffLine = (patched.body.count.lines as Array<{ id: string; difference: number | null }>).find(
    (l) => l.id === line.id,
  );
  assert.equal(diffLine?.difference, 1);
  await postWithSession(app, hostA, `/api/v1/store/counts/${countId}/submit`, {}, keeper, 200);
  const keeperApprove = await postWithSession(
    app,
    hostA,
    `/api/v1/store/counts/${countId}/approve`,
    {},
    keeper,
    403,
  );
  assert.equal(keeperApprove.body.code, 'STORE_FORBIDDEN');
  await postWithSession(app, hostA, `/api/v1/store/counts/${countId}/approve`, {}, admin, 200);
  const after = await request(app.getHttpServer())
    .get(`/api/v1/store/items/${itemId}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const sizeAfter = (after.body.item.sizes as Array<{ label: string; qty: number }>).find((s) => s.label === 'Size 8');
  assert.equal(sizeAfter?.qty, 1);

  const low = await request(app.getHttpServer())
    .get('/api/v1/store/items?lowOnly=1')
    .set('Host', hostA)
    .set('Cookie', keeper.cookies)
    .expect(200);
  assert.ok((low.body.items as Array<{ id: string }>).some((row) => row.id === itemId));

  await postWithSession(
    app,
    hostA,
    `/api/v1/store/items/${itemId}/issue`,
    { sizeId: size8.id, qty: 1, issuedTo: 'department', departmentLabel: 'Science' },
    keeper,
    200,
  );
  const afterIssue = await request(app.getHttpServer())
    .get(`/api/v1/store/reports?from=${fromDay}&to=${toDay}`)
    .set('Host', hostA)
    .set('Cookie', keeper.cookies)
    .expect(200);
  const issued = (afterIssue.body.movements as Array<{ kind: string; issuedToName?: string; issuedToType?: string }>).find(
    (m) => m.kind === 'issue',
  );
  assert.equal(issued?.issuedToType, 'department');
  assert.equal(issued?.issuedToName, 'Science');

  const goodsIn = await postWithSession(
    app,
    hostA,
    '/api/v1/store/items',
    {
      name: 'House T-shirt',
      categoryId: uniforms.id,
      unit: 'piece',
      reorderQty: 5,
    },
    keeper,
    201,
  );
  const goodsId = goodsIn.body.item.id as string;
  const goodsSize = (goodsIn.body.item.sizes as Array<{ id: string }>)[0];
  assert.ok(goodsSize);
  await postWithSession(
    app,
    hostA,
    `/api/v1/store/items/${goodsId}/receive`,
    { sizeId: goodsSize.id, qty: 12, supplier: 'Kaduna Textiles', deliveryNote: 'DN-new' },
    keeper,
    200,
  );

  const assetCat = (ctx.body.categories as Array<{ id: string; name: string; kind: string }>).find(
    (c) => c.kind === 'asset' && c.name === 'Computers & ICT',
  );
  assert.ok(assetCat);
  const keeperAsset = await postWithSession(
    app,
    hostA,
    '/api/v1/store/assets',
    {
      tagNumber: `SKA/ICT/${stamp}`,
      categoryId: assetCat.id,
      description: 'Epson projector EB-X06',
      custodianType: 'none',
      condition: 'good',
      status: 'in_use',
    },
    keeper,
    403,
  );
  assert.equal(keeperAsset.body.code, 'STORE_FORBIDDEN');
  await postWithSession(
    app,
    hostA,
    '/api/v1/store/assets',
    {
      tagNumber: `SKA/ICT/${stamp}`,
      categoryId: assetCat.id,
      description: 'Epson projector EB-X06',
      location: 'ICT room',
      custodianType: 'none',
      condition: 'good',
      status: 'in_use',
    },
    admin,
    201,
  );

  await patchWithSession(app, hostA, '/api/v1/store/settings', { parentPriceList: true }, admin, 200);
  const parentOn = await request(app.getHttpServer())
    .get('/api/v1/store/price-list')
    .set('Host', hostA)
    .set('Cookie', parent.cookies)
    .expect(200);
  assert.equal(parentOn.body.enabled, true);
  assert.ok((parentOn.body.items as unknown[]).length >= 1);
  assert.equal(Object.prototype.hasOwnProperty.call(parentOn.body.items[0], 'qty'), false);

  const xls = await request(app.getHttpServer())
    .get('/api/v1/store/export/stock')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(xls.headers['content-type']), /excel/i);
});
