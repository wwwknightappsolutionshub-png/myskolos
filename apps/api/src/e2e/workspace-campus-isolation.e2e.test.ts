import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createCampus } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import { TEST_ORIGIN, loginSession, patchWithSession, postUnsafe } from './http-helpers.js';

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
let exclusiveCampusId: string;
const stamp = Date.now();
const password = 'Workspace-Campus-Iso-99!';
const adminEmailA = `ws.campus.a.${stamp}@example.test`;
const adminEmailB = `ws.campus.b.${stamp}@example.test`;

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
    displayName: 'WS Campus A',
    slug: `ws-campus-a-${stamp}`,
    primaryHost: `ws-campus-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'WS Campus B',
    slug: `ws-campus-b-${stamp}`,
    primaryHost: `ws-campus-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;

  app = await createHttpApp();

  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmailA, password, displayName: 'WS Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmailB, password, displayName: 'WS Admin B' },
    201,
  );

  const adminARecord = await env.connections.withTenantClient(a, async (client) => {
    const row = await client.query(`SELECT id FROM school_accounts WHERE email_normalized = $1 LIMIT 1`, [
      adminEmailA.toLowerCase(),
    ]);
    return String(row.rows[0]?.id);
  });

  const exclusive = await env.connections.withTenantClient(a, (client) =>
    createCampus(client, adminARecord, {
      code: `WSE2E${String(stamp).slice(-5)}`,
      name: `E2E exclusive ${stamp}`,
    }),
  );
  exclusiveCampusId = exclusive.id;
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('School B cannot PATCH workspace/campus with School A exclusive campus id (HTTP)', async () => {
  const sessionA = await loginSession(app, hostA, { email: adminEmailA, password });
  const sessionB = await loginSession(app, hostB, { email: adminEmailB, password });

  const listB = await request(app.getHttpServer())
    .get('/api/v1/school/campuses')
    .set('Host', hostB)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionB.cookies)
    .expect(200);
  const idsB = (listB.body.campuses as Array<{ id: string }>).map((c) => c.id);
  assert.ok(!idsB.includes(exclusiveCampusId));

  const listA = await request(app.getHttpServer())
    .get('/api/v1/school/campuses')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.ok((listA.body.campuses as Array<{ id: string }>).some((c) => c.id === exclusiveCampusId));

  const wsBeforeB = await request(app.getHttpServer())
    .get('/api/v1/school/workspace')
    .set('Host', hostB)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionB.cookies)
    .expect(200);
  const beforeSel = wsBeforeB.body.workspace.workspaceCampusId as string | null;

  const rejected = await request(app.getHttpServer())
    .patch('/api/v1/school/workspace/campus')
    .set('Host', hostB)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionB.cookies)
    .set('x-csrf-token', sessionB.csrfToken)
    .send({ campusId: exclusiveCampusId })
    .expect(403);
  assert.equal(rejected.body.code, 'CAMPUS_NOT_FOUND');
  assert.ok(!String(rejected.text).includes(`E2E exclusive ${stamp}`));

  const wsAfterB = await request(app.getHttpServer())
    .get('/api/v1/school/workspace')
    .set('Host', hostB)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionB.cookies)
    .expect(200);
  assert.equal(wsAfterB.body.workspace.workspaceCampusId, beforeSel);

  const wsA = await request(app.getHttpServer())
    .get('/api/v1/school/workspace')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.ok(wsA.body.workspace.campuses.some((c: { id: string }) => c.id === exclusiveCampusId));
});