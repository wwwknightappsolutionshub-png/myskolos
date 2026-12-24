import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHash } from 'node:crypto';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  platformLoginSession,
  seedPlatformAdminWithMfa,
} from './http-helpers.js';

const INGEST_SECRET = 'e2e-marketing-ingest-secret-32chars-min';

let app: INestApplication;
let env: TestEnv;
let host: string;

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.MARKETING_CONTACT_INGEST_SECRET = INGEST_SECRET;
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const tenant = await env.provisioner.provision({
    displayName: 'Marketing Ingest E2E',
    slug: `mkt-ing-${Date.now()}`,
    primaryHost: `mkt-ing-${Date.now()}.test.localhost`,
  });
  host = tenant.primaryHost;
  app = await createHttpApp();
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('marketing ingest stores lead and CC can list it', async () => {
  const stamp = Date.now();
  const email = `operator.${stamp}@school.test`;
  const ipHash = createHash('sha256').update('e2e-ip').digest('hex').slice(0, 16);

  const ingest = await request(app.getHttpServer())
    .post('/api/v1/internal/marketing/contact')
    .set('X-MySkolOS-Marketing-Ingest', INGEST_SECRET)
    .send({
      name: 'Test Operator',
      email,
      organisation: 'Synthetic Academy',
      message: 'Evaluating MySkolOS for a local pilot with synthetic data only.',
      ipHash,
    });
  assert.equal(ingest.status, 202);
  assert.equal(ingest.body.ok, true);
  assert.ok(ingest.body.leadId);

  const creds = await seedPlatformAdminWithMfa(app, host, `mkt.cc.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const list = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/marketing/leads?limit=50')
    .set('Cookie', session.cookie)
    .set('X-Forwarded-Host', host)
    .set('Origin', TEST_ORIGIN);
  assert.equal(list.status, 200);
  const row = (list.body.leads as Array<{ emailNormalized: string }>).find(
    (l) => l.emailNormalized === email.toLowerCase(),
  );
  assert.ok(row, 'lead visible in platform CC list');
});

test('marketing ingest rejects plus-alias email', async () => {
  const res = await request(app.getHttpServer())
    .post('/api/v1/internal/marketing/contact')
    .set('X-MySkolOS-Marketing-Ingest', INGEST_SECRET)
    .send({
      name: 'Bad Alias',
      email: 'user+1@school.test',
      organisation: 'Synthetic Academy',
      message: 'This should fail validation on the server.',
      ipHash: 'hash',
    });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'MARKETING_LEAD_INVALID_EMAIL');
});