import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import { TEST_ORIGIN, loginSession, patchWithSession, postUnsafe, postWithSession } from './http-helpers.js';

function loadDotEnv(): void {
  const candidates = [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      if (!(t.slice(0, i) in process.env)) process.env[t.slice(0, i)] = t.slice(i + 1);
    }
  }
}

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

let app: INestApplication;
let env: TestEnv;
let hostA: string;
let hostB: string;
const stamp = Date.now();
const password = 'L8-Cms-E2E-99!';
const adminEmail = `admin.l8.${stamp}@example.test`;
const adminBEmail = `admin.l8b.${stamp}@example.test`;
const teacherEmail = `teach.l8.${stamp}@example.test`;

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
    displayName: 'L8 Website A',
    slug: `l8-a-${stamp}`,
    primaryHost: `l8-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L8 Website B',
    slug: `l8-b-${stamp}`,
    primaryHost: `l8-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L8 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L8 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Website Teacher',
      roleId: 'teacher',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L8 school website: draft, publish, public delivery, isolation',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const agent = () => request(app.getHttpServer());

    await agent().get('/api/v1/websites').set('Host', hostA).expect(401);
    const teacherList = await agent()
      .get('/api/v1/websites')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(403);
    assert.equal(teacherList.body.code, 'WEBSITE_FORBIDDEN');

    const listed = await agent()
      .get('/api/v1/websites')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const home = (listed.body.pages as Array<{ id: string; slug: string; status: string }>).find(
      (p) => p.slug === 'home',
    );
    assert.ok(home);
    const about = (listed.body.pages as Array<{ id: string; slug: string }>).find((p) => p.slug === 'about');
    assert.ok(about);

    const publicBefore = await agent().get('/api/v1/public/website/pages/home').set('Host', hostA).expect(403);
    assert.equal(publicBefore.body.code, 'NOT_FOUND');

    await patchWithSession(
      app,
      hostA,
      `/api/v1/websites/pages/${home.id}`,
      { title: 'Welcome to School A', body: '<p>Open day is for families. No pupil names.</p><script>x()</script>' },
      admin,
      200,
    );
    await agent()
      .post(`/api/v1/websites/pages/${home.id}/cover`)
      .set('Host', hostA)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrfToken)
      .attach('file', PNG_1X1, { filename: 'cover.png', contentType: 'image/png' })
      .expect(200);

    await postWithSession(app, hostA, `/api/v1/websites/pages/${home.id}/publish`, {}, admin, 200);

    const publicHome = await agent().get('/api/v1/public/website/pages/home').set('Host', hostA).expect(200);
    assert.equal(publicHome.body.page.title, 'Welcome to School A');
    assert.equal(String(publicHome.body.page.body).includes('<script>'), false);
    assert.equal(String(publicHome.body.page.body).includes('Open day'), true);
    assert.equal(JSON.stringify(publicHome.body).includes('draftBody'), false);

    const cover = await agent().get('/api/v1/public/website/pages/home/cover').set('Host', hostA).expect(200);
    assert.match(String(cover.headers['content-type']), /image\/png/);

    await agent().get('/api/v1/public/website/pages/about').set('Host', hostA).expect(403);

    await patchWithSession(
      app,
      hostA,
      `/api/v1/websites/seo`,
      { siteTitle: 'School A public site', siteDescription: 'Synthetic Target A school', robotsIndex: false },
      admin,
      200,
    );

    await agent()
      .post(`/api/v1/websites/pages/${home.id}/cover`)
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .set('Origin', TEST_ORIGIN)
      .attach('file', PNG_1X1, { filename: 'nocsrf.png', contentType: 'image/png' })
      .expect(403);

    const cross = await postWithSession(
      app,
      hostB,
      `/api/v1/websites/pages/${home.id}/publish`,
      {},
      adminB,
      403,
    );
    assert.equal(cross.body.code, 'NOT_FOUND');
    const schoolBPublic = await agent().get('/api/v1/public/website').set('Host', hostB).expect(200);
    assert.equal(JSON.stringify(schoolBPublic.body).includes('Welcome to School A'), false);
    assert.equal(JSON.stringify(schoolBPublic.body).includes('Open day is for families'), false);

    await agent().get('/api/v1/public/website').set('Host', 'unknown.test.localhost').expect(403);

    await postWithSession(app, hostA, `/api/v1/websites/pages/${home.id}/unpublish`, {}, admin, 200);
    await agent().get('/api/v1/public/website/pages/home').set('Host', hostA).expect(403);
    await agent().get('/api/v1/public/website/pages/home/cover').set('Host', hostA).expect(403);
  },
);
