import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  loginSession,
  patchWithSession,
  postUnsafe,
  postWithSession,
  putWithSession,
  seedPlatformAdminWithMfa,
  platformLoginSession,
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
let tenantA: string;
let tenantB: string;
const stamp = Date.now();
const password = 'Providers-E2E-99!';
const adminEmail = `admin.prov.${stamp}@example.test`;
const teacherEmail = `teacher.prov.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  if (!process.env.APP_ENCRYPTION_KEY || process.env.APP_ENCRYPTION_KEY.length < 16) {
    process.env.APP_ENCRYPTION_KEY = 'local-test-encryption-key-32b';
  }
  process.env.NODE_ENV = 'test';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Provider E2E A',
    slug: `prov-a-${stamp}`,
    primaryHost: `prov-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Provider E2E B',
    slug: `prov-b-${stamp}`,
    primaryHost: `prov-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  tenantA = a.id;
  tenantB = b.id;
  app = await createHttpApp();
  await postUnsafe(app, hostA, '/api/v1/auth/dev/bootstrap-admin', {
    email: adminEmail,
    password,
    displayName: 'Provider Admin',
  }, 201);
  const recordA = await env.registry.getById(a.id);
  assert.ok(recordA);
  await env.connections.withTenantClient(recordA, (client) =>
    createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Provider Teacher',
      roleId: 'teacher',
    }),
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('provider centre: samples, secrets, availability, WhatsApp uniqueness, boundaries', async () => {
  const creds = await seedPlatformAdminWithMfa(app, hostA, `plat.prov.${stamp}@platform.test`);
  const platform = await platformLoginSession(app, hostA, creds);
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });

  const denied = await request(app.getHttpServer())
    .get('/api/v1/platform/integrations')
    .set('Host', hostA)
    .set('Cookie', admin.cookies);
  assert.equal(denied.status, 401);

  const teacherChannels = await request(app.getHttpServer())
    .get('/api/v1/school/control-centre/channels')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies);
  assert.equal(teacherChannels.status, 403);

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/integrations?kind=email')
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  const sample = (listed.body.configs as Array<{ id: string; displayName: string; isSample: boolean; effectiveGlobalEnabled: boolean }>).find(
    (row) => row.displayName.startsWith('SAMPLE —'),
  );
  assert.ok(sample);
  assert.equal(sample.isSample, true);
  assert.equal(sample.effectiveGlobalEnabled, false);

  const created = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/integrations',
    {
      kind: 'email',
      displayName: 'Lab email configuration',
      providerType: 'synthetic',
      endpointUrl: 'https://example.invalid/email',
      senderName: 'MySkolOS lab',
      senderEmail: 'notices@example.invalid',
      secretRef: 'test:synthetic',
      testMode: true,
      globalEnabled: true,
      isCentral: false,
      environment: 'development',
    },
    platform,
    201,
  );
  const id = created.body.config.id as string;
  assert.equal(created.body.config.secretConfigured, true);
  assert.equal(created.body.config.effectiveGlobalEnabled, false);
  assert.equal(JSON.stringify(created.body).includes('test:synthetic'), false);

  const reloaded = await request(app.getHttpServer())
    .get(`/api/v1/platform/integrations/${id}`)
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  assert.equal(reloaded.body.config.senderEmail, 'notices@example.invalid');

  const updated = await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${id}`,
    { senderName: 'MySkolOS notices', replyTo: 'reply@example.invalid' },
    platform,
    200,
  );
  assert.equal(updated.body.config.senderName, 'MySkolOS notices');
  assert.ok(updated.body.config.revision >= 2);

  const tested = await postWithSession(app, hostA, `/api/v1/platform/integrations/${id}/test`, {}, platform, 200);
  assert.equal(tested.body.outcome, 'simulated');
  assert.equal(tested.body.liveConnection, false);
  assert.notEqual(tested.body.config.configStatus, 'verified_connection');
  assert.match(String(tested.body.detail), /not a live provider/i);

  const badSecret = await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${id}`,
    { secretRef: 'plain-password' },
    platform,
    403,
  );
  assert.equal(badSecret.body.code, 'PROVIDER_SECRET_REF_INVALID');

  await postWithSession(
    app,
    hostA,
    `/api/v1/platform/messaging-tenants/${tenantA}`,
    { emailAllowed: false, smsEnabled: false },
    platform,
    200,
  );
  const channelsOff = await request(app.getHttpServer())
    .get('/api/v1/school/control-centre/channels')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const emailOff = (channelsOff.body.channels as Array<{ channel: string; statusLabel: string }>).find(
    (row) => row.channel === 'email',
  );
  assert.equal(emailOff?.statusLabel, 'Disabled by platform owner for this school');

  await postWithSession(
    app,
    hostA,
    `/api/v1/platform/messaging-tenants/${tenantA}`,
    { emailAllowed: true },
    platform,
    200,
  );
  await patchWithSession(
    app,
    hostA,
    '/api/v1/school/control-centre',
    { notifyEmail: false, whatsappNumber: '+2348030001111' },
    admin,
    200,
  );
  const channelsSchool = await request(app.getHttpServer())
    .get('/api/v1/school/control-centre/channels')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const emailSchool = (channelsSchool.body.channels as Array<{ channel: string; statusLabel: string }>).find(
    (row) => row.channel === 'email',
  );
  const wa = (channelsSchool.body.channels as Array<{ channel: string; statusLabel: string }>).find(
    (row) => row.channel === 'whatsapp',
  );
  assert.equal(emailSchool?.statusLabel, 'Disabled by school');
  assert.ok(wa);

  const numbers = await request(app.getHttpServer())
    .get('/api/v1/platform/integrations/whatsapp-numbers')
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  const schoolANumber = (numbers.body.numbers as Array<{ tenantId: string; verification: string; number: string }>).find(
    (row) => row.tenantId === tenantA,
  );
  assert.equal(schoolANumber?.verification, 'pending');
  assert.equal(schoolANumber?.number, '+2348030001111');

  await postUnsafe(app, hostB, '/api/v1/auth/dev/bootstrap-admin', {
    email: `admin.b.${stamp}@example.test`,
    password,
    displayName: 'Provider Admin B',
  }, 201);
  const adminB = await loginSession(app, hostB, { email: `admin.b.${stamp}@example.test`, password });
  const clash = await patchWithSession(
    app,
    hostB,
    '/api/v1/school/control-centre',
    { whatsappNumber: '+234 803 000 1111' },
    adminB,
    403,
  );
  assert.equal(clash.body.code, 'WHATSAPP_NUMBER_IN_USE');

  const education = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/integrations',
    {
      kind: 'education',
      displayName: 'SAMPLE — local examination registration',
      providerType: 'synthetic',
      endpointUrl: 'https://example.invalid/education',
      organisationName: 'Example Examination Office',
      category: 'examination',
      environment: 'development',
      approvalStatus: 'recorded',
      approvalEvidence: 'Local test record only',
    },
    platform,
    201,
  );
  const educationId = education.body.config.id as string;
  assert.equal(education.body.config.approvalStatus, 'recorded');
  assert.equal(education.body.config.activationStatus, 'inactive');
  const mapped = await putWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${educationId}/schools/${tenantB}`,
    { eligible: true },
    platform,
    200,
  );
  assert.equal(mapped.body.schools[0].tenantId, tenantB);
  const suspended = await postWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${educationId}/suspend`,
    {},
    platform,
    200,
  );
  assert.equal(suspended.body.config.activationStatus, 'suspended');
  const resumed = await postWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${educationId}/reactivate`,
    {},
    platform,
    200,
  );
  assert.equal(resumed.body.activated, false);
  assert.equal(resumed.body.code, 'PROVIDER_NOT_VERIFIED');

  const bvn = await postWithSession(app, hostA, '/api/v1/school/control-centre/bvn', { bvn: '12345678901' }, admin, 403);
  assert.equal(bvn.body.code, 'BVN_PROHIBITED');
  await postWithSession(app, hostA, '/api/v1/platform/paystack-settings', { adapter: 'none' }, platform, 200);
  const fee = await postWithSession(
    app,
    hostA,
    '/api/v1/fees/invoices/00000000-0000-4000-8000-000000000099/paystack-checkout',
    {},
    admin,
    400,
  );
  assert.equal(fee.body.code, 'PAYSTACK_DISABLED');
  const payout = await postWithSession(
    app,
    hostA,
    '/api/v1/payroll/runs/00000000-0000-4000-8000-000000000099/paystack-payout',
    {},
    admin,
    404,
  );
  assert.equal(payout.body.code, 'PAYROLL_NOT_FOUND');
});

async function channelLabels(cookies: string): Promise<Map<string, string>> {
  const res = await request(app.getHttpServer())
    .get('/api/v1/school/control-centre/channels')
    .set('Host', hostA)
    .set('Cookie', cookies)
    .expect(200);
  const map = new Map<string, string>();
  for (const row of res.body.channels as Array<{ channel: string; statusLabel: string }>) {
    map.set(row.channel, row.statusLabel);
  }
  return map;
}

test('SMS configuration, secrets, and the three availability switches', async () => {
  const creds = await seedPlatformAdminWithMfa(app, hostA, `plat.sms.${stamp}@platform.test`);
  const platform = await platformLoginSession(app, hostA, creds);
  const admin = await loginSession(app, hostA, { email: adminEmail, password });

  const created = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/integrations',
    {
      kind: 'sms',
      displayName: `SAMPLE — SMS QA ${stamp}`,
      providerType: 'synthetic_development',
      endpointUrl: 'https://example.invalid/sms',
      senderName: 'LABSMS',
      countryRegion: 'NG',
      defaultCountryCode: '234',
      messageEncoding: 'gsm',
      segmentLimit: 1,
      secretRef: 'test:synthetic',
      testMode: true,
      globalEnabled: false,
      isCentral: false,
      isSample: true,
      environment: 'development',
    },
    platform,
    201,
  );
  const id = created.body.config.id as string;
  assert.equal(created.body.config.secretConfigured, true);
  assert.equal(created.body.config.effectiveGlobalEnabled, false);
  assert.equal(JSON.stringify(created.body).includes('test:synthetic'), false);

  const reloaded = await request(app.getHttpServer())
    .get(`/api/v1/platform/integrations/${id}`)
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  assert.equal(reloaded.body.config.senderName, 'LABSMS');
  assert.equal(reloaded.body.config.defaultCountryCode, '234');
  assert.equal(JSON.stringify(reloaded.body).includes('test:synthetic'), false);

  const bad = await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${id}`,
    { secretRef: 'plain-sms-password' },
    platform,
    403,
  );
  assert.equal(bad.body.code, 'PROVIDER_SECRET_REF_INVALID');

  const schoolEdit = await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${id}`,
    { senderName: 'SCHOOL' },
    admin,
    401,
  );
  assert.equal(schoolEdit.body.code, 'PLATFORM_AUTH_REQUIRED');
  const schoolSuspend = await postWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${id}/suspend`,
    {},
    admin,
    401,
  );
  assert.equal(schoolSuspend.body.code, 'PLATFORM_AUTH_REQUIRED');

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/integrations?kind=sms')
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  const central = (listed.body.configs as Array<{ id: string; isCentral: boolean; globalEnabled: boolean }>).find(
    (row) => row.isCentral,
  );
  assert.ok(central);
  const centralBefore = await request(app.getHttpServer())
    .get(`/api/v1/platform/integrations/${central.id}`)
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  if (centralBefore.body.config.configStatus === 'suspended') {
    await postWithSession(app, hostA, `/api/v1/platform/integrations/${central.id}/reactivate`, {}, platform, 200);
  }

  await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}`,
    { globalEnabled: false },
    platform,
    200,
  );
  await patchWithSession(app, hostA, '/api/v1/school/control-centre', { notifySms: true }, admin, 200);
  let labels = await channelLabels(admin.cookies);
  assert.equal(labels.get('sms'), 'Platform unavailable');

  await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}`,
    { globalEnabled: true },
    platform,
    200,
  );
  const packageBlock = await postWithSession(
    app,
    hostA,
    `/api/v1/platform/messaging-tenants/${tenantA}`,
    { smsEnabled: true },
    platform,
    403,
  );
  assert.equal(packageBlock.body.code, 'SMS_PACKAGE_DISABLED');
  labels = await channelLabels(admin.cookies);
  assert.equal(labels.get('sms'), 'Disabled by platform owner for this school');
  assert.notEqual(labels.get('sms'), 'Connected and active');

  const suspended = await postWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}/suspend`,
    {},
    platform,
    200,
  );
  assert.equal(suspended.body.config.configStatus, 'suspended');
  assert.equal(suspended.body.config.connectionLabel, 'Sample configuration — not a live provider');
  labels = await channelLabels(admin.cookies);
  assert.equal(labels.get('sms'), 'Platform unavailable');
  const resumed = await postWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}/reactivate`,
    {},
    platform,
    200,
  );
  assert.equal(resumed.body.activated, false);
  assert.equal(resumed.body.code, 'PROVIDER_NOT_VERIFIED');

  await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}`,
    { globalEnabled: centralBefore.body.config.globalEnabled },
    platform,
    200,
  );
  await patchWithSession(app, hostA, '/api/v1/school/control-centre', { notifySms: false }, admin, 200);
  const events = (reloaded.body.events as Array<{ summary: string }>).concat(
    (
      await request(app.getHttpServer())
        .get(`/api/v1/platform/integrations/${id}`)
        .set('Host', hostA)
        .set('Cookie', platform.cookies)
        .expect(200)
    ).body.events as Array<{ summary: string }>,
  );
  assert.equal(events.some((row) => /test:synthetic|plain-sms-password/i.test(row.summary)), false);
});

test('Web Push configuration, VAPID validation, and the three availability switches', async () => {
  const creds = await seedPlatformAdminWithMfa(app, hostA, `plat.push.${stamp}@platform.test`);
  const platform = await platformLoginSession(app, hostA, creds);
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const publicKey = 'BLabSyntheticVapidPublicKeyValue1234567890';

  const created = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/integrations',
    {
      kind: 'web_push',
      displayName: `SAMPLE — Web Push QA ${stamp}`,
      providerType: 'web_push',
      deliveryMethod: 'web_push',
      vapidPublicKey: publicKey,
      vapidSubject: 'mailto:push@example.invalid',
      secretRef: 'test:synthetic',
      testMode: true,
      globalEnabled: true,
      isCentral: false,
      isSample: true,
      environment: 'development',
    },
    platform,
    201,
  );
  const id = created.body.config.id as string;
  assert.equal(created.body.config.vapidPublicKey, publicKey);
  assert.equal(created.body.config.secretConfigured, true);
  assert.equal(created.body.config.effectiveGlobalEnabled, false);
  assert.equal(JSON.stringify(created.body).includes('test:synthetic'), false);

  const privateKey = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/integrations',
    {
      kind: 'web_push',
      displayName: `SAMPLE — Web Push private ${stamp}`,
      vapidPublicKey: '-----BEGIN PRIVATE KEY-----\nAAAA',
      isSample: true,
    },
    platform,
    403,
  );
  assert.equal(privateKey.body.code, 'PROVIDER_INVALID');
  const shortKey = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/integrations',
    { kind: 'web_push', displayName: `SAMPLE — Web Push short ${stamp}`, vapidPublicKey: 'too-short', isSample: true },
    platform,
    403,
  );
  assert.equal(shortKey.body.code, 'PROVIDER_INVALID');
  const badSecret = await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${id}`,
    { secretRef: 'raw-private-key' },
    platform,
    403,
  );
  assert.equal(badSecret.body.code, 'PROVIDER_SECRET_REF_INVALID');

  const reloaded = await request(app.getHttpServer())
    .get(`/api/v1/platform/integrations/${id}`)
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  assert.equal(reloaded.body.config.vapidPublicKey, publicKey);
  assert.equal(JSON.stringify(reloaded.body).includes('test:synthetic'), false);
  assert.equal(JSON.stringify(reloaded.body).includes('BEGIN PRIVATE KEY'), false);

  const school = await request(app.getHttpServer())
    .get(`/api/v1/platform/integrations/${id}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies);
  assert.equal(school.status, 401);
  assert.equal(school.body.code, 'PLATFORM_AUTH_REQUIRED');

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/integrations?kind=web_push')
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  const central = (listed.body.configs as Array<{ id: string; isCentral: boolean }>).find((row) => row.isCentral);
  assert.ok(central);
  const centralBefore = await request(app.getHttpServer())
    .get(`/api/v1/platform/integrations/${central.id}`)
    .set('Host', hostA)
    .set('Cookie', platform.cookies)
    .expect(200);
  if (centralBefore.body.config.configStatus === 'suspended') {
    await postWithSession(app, hostA, `/api/v1/platform/integrations/${central.id}/reactivate`, {}, platform, 200);
  }

  await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}`,
    { globalEnabled: false },
    platform,
    200,
  );
  await postWithSession(
    app,
    hostA,
    `/api/v1/platform/messaging-tenants/${tenantA}`,
    { webPushAllowed: true },
    platform,
    200,
  );
  await patchWithSession(app, hostA, '/api/v1/school/control-centre', { notifyPush: true }, admin, 200);
  let labels = await channelLabels(admin.cookies);
  assert.equal(labels.get('web_push'), 'Platform unavailable');

  await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}`,
    { globalEnabled: true },
    platform,
    200,
  );
  await postWithSession(
    app,
    hostA,
    `/api/v1/platform/messaging-tenants/${tenantA}`,
    { webPushAllowed: false },
    platform,
    200,
  );
  labels = await channelLabels(admin.cookies);
  assert.equal(labels.get('web_push'), 'Disabled by platform owner for this school');

  await postWithSession(
    app,
    hostA,
    `/api/v1/platform/messaging-tenants/${tenantA}`,
    { webPushAllowed: true },
    platform,
    200,
  );
  await patchWithSession(app, hostA, '/api/v1/school/control-centre', { notifyPush: false }, admin, 200);
  labels = await channelLabels(admin.cookies);
  assert.equal(labels.get('web_push'), 'Disabled by school');

  await patchWithSession(app, hostA, '/api/v1/school/control-centre', { notifyPush: true }, admin, 200);
  labels = await channelLabels(admin.cookies);
  assert.equal(labels.get('web_push'), 'Awaiting configuration');
  assert.notEqual(labels.get('web_push'), 'Connected and active');

  const suspended = await postWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}/suspend`,
    {},
    platform,
    200,
  );
  assert.equal(suspended.body.config.configStatus, 'suspended');
  assert.equal(suspended.body.config.connectionLabel, 'Sample configuration — not a live provider');
  labels = await channelLabels(admin.cookies);
  assert.equal(labels.get('web_push'), 'Platform unavailable');
  const resumed = await postWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}/reactivate`,
    {},
    platform,
    200,
  );
  assert.equal(resumed.body.activated, false);

  await patchWithSession(
    app,
    hostA,
    `/api/v1/platform/integrations/${central.id}`,
    { globalEnabled: centralBefore.body.config.globalEnabled },
    platform,
    200,
  );
  await postWithSession(
    app,
    hostA,
    `/api/v1/platform/messaging-tenants/${tenantA}`,
    { webPushAllowed: false },
    platform,
    200,
  );
  await patchWithSession(app, hostA, '/api/v1/school/control-centre', { notifyPush: false }, admin, 200);
});

test('provider security, tenant isolation, fees, payroll, BVN, and AI boundaries', async () => {
  const creds = await seedPlatformAdminWithMfa(app, hostA, `plat.sec.${stamp}@platform.test`);
  const platform = await platformLoginSession(app, hostA, creds);
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const recordA = await env.registry.getById(tenantA);
  assert.ok(recordA);
  const bursarEmail = `bursar.prov.${stamp}@example.test`;
  await env.connections.withTenantClient(recordA, (client) =>
    createSchoolAccount(client, {
      email: bursarEmail,
      password,
      displayName: 'Provider Bursar',
      roleId: 'bursar',
    }),
  );
  const bursar = await loginSession(app, hostA, { email: bursarEmail, password });

  const education = await request(app.getHttpServer())
    .get('/api/v1/platform/integrations?kind=education')
    .set('Host', hostA)
    .set('Cookie', admin.cookies);
  assert.equal(education.status, 401);
  assert.equal(education.body.code, 'PLATFORM_AUTH_REQUIRED');

  const unknown = await postUnsafe(
    app,
    `unknown.prov.${stamp}.test.localhost`,
    '/api/v1/auth/session',
    { email: adminEmail, password },
    403,
  );
  assert.equal(unknown.body.code, 'TENANT_UNKNOWN');

  const teacherChannels = await request(app.getHttpServer())
    .patch('/api/v1/school/control-centre')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', teacher.cookies)
    .set('x-csrf-token', teacher.csrfToken)
    .send({ notifySms: true });
  assert.equal(teacherChannels.status, 403);

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `Prov Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    admin,
    201,
  );
  const term = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-terms',
    {
      academicYearId: year.body.academicYear.id,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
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
      code: `P${String(stamp).slice(-4)}`,
      displayName: 'Provider Grade',
      educationStage: 'JSS',
      sequenceNo: (stamp % 300) + 80,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: year.body.academicYear.id, gradeLevelId: grade.body.gradeLevel.id, name: 'Provider A' },
    admin,
    201,
  );
  const student = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Fee',
      familyName: 'Check',
      dateOfBirth: '2014-04-04',
      gender: 'female',
      academicYearId: year.body.academicYear.id,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Guard',
        familyName: 'Check',
        relationship: 'mother',
        email: `guard.prov.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const studentId = student.body.student.id as string;
  const schedule = await postWithSession(
    app,
    hostA,
    '/api/v1/fees/schedules',
    {
      name: 'Provider fees',
      academicYearId: year.body.academicYear.id,
      academicTermId: term.body.academicTerm.id,
      classGroupId: klass.body.class.id,
      dueOn: '2026-10-15',
      items: [{ code: 'TUI', description: 'Tuition', quantity: 1, unitPriceKobo: 300000 }],
    },
    admin,
    201,
  );
  await postWithSession(app, hostA, `/api/v1/fees/schedules/${schedule.body.schedule.id}/activate`, {}, admin, 200);
  const issued = await postWithSession(
    app,
    hostA,
    '/api/v1/fees/invoices',
    { feeScheduleId: schedule.body.schedule.id, studentIds: [studentId] },
    admin,
    201,
  );
  const invoiceId = issued.body.invoices[0].id as string;
  const teacherPay = await postWithSession(
    app,
    hostA,
    '/api/v1/payments',
    {
      studentId,
      amountKobo: 100000,
      method: 'cash',
      paidOn: '2026-10-16',
      idempotencyKey: `prov-teacher-${stamp}`,
      allocations: [{ invoiceId, amountKobo: 100000 }],
    },
    teacher,
    403,
  );
  assert.equal(teacherPay.body.code, 'FEE_ADMIN_REQUIRED');
  for (const method of ['cash', 'bank_transfer', 'pos'] as const) {
    const paid = await postWithSession(
      app,
      hostA,
      '/api/v1/payments',
      {
        studentId,
        amountKobo: 100000,
        method,
        paidOn: '2026-10-16',
        idempotencyKey: `prov-${method}-${stamp}`,
        allocations: [{ invoiceId, amountKobo: 100000 }],
      },
      admin,
      201,
    );
    assert.equal(paid.body.payment.method, method);
  }
  await postWithSession(app, hostA, '/api/v1/platform/paystack-settings', { adapter: 'none' }, platform, 200);
  const online = await postWithSession(
    app,
    hostA,
    `/api/v1/fees/invoices/${invoiceId}/paystack-checkout`,
    {},
    admin,
    400,
  );
  assert.equal(online.body.code, 'PAYSTACK_DISABLED');

  const staff = await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    { givenName: 'Pay', familyName: `Roll${stamp}`, jobTitle: 'Teacher' },
    admin,
    201,
  );
  const teacherPayroll = await postWithSession(
    app,
    hostA,
    '/api/v1/payroll/entries',
    { periodMonth: '2026-11', staffId: staff.body.staff.id, grossKobo: 1000000, deductions: [] },
    teacher,
    403,
  );
  assert.equal(teacherPayroll.body.code, 'PAYROLL_OPERATOR_REQUIRED');
  const entry = await postWithSession(
    app,
    hostA,
    '/api/v1/payroll/entries',
    { periodMonth: '2026-11', staffId: staff.body.staff.id, grossKobo: 1000000, deductions: [] },
    bursar,
    201,
  );
  const bursarApprove = await postWithSession(
    app,
    hostA,
    `/api/v1/payroll/entries/${entry.body.entry.id}/approve`,
    {},
    bursar,
    403,
  );
  assert.equal(bursarApprove.body.code, 'PAYROLL_ADMIN_REQUIRED');
  await postWithSession(app, hostA, `/api/v1/payroll/entries/${entry.body.entry.id}/approve`, {}, admin, 200);
  const payout = await postWithSession(
    app,
    hostA,
    `/api/v1/payroll/runs/${entry.body.entry.payrollRunId}/paystack-payout`,
    {},
    admin,
    400,
  );
  assert.equal(payout.body.code, 'PAYSTACK_DISABLED');

  const schoolSub = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/cc/subscriptions',
    { tenantId: tenantA, periodLabel: '2026-11', amountMinor: 1000 },
    admin,
    403,
  );
  assert.equal(schoolSub.body.code, 'SCHOOL_SESSION_FORBIDDEN');

  const bvn = await postWithSession(app, hostA, '/api/v1/school/control-centre/bvn/reveal', {}, admin, 403);
  assert.equal(bvn.body.code, 'BVN_PROHIBITED');
  const ai = await request(app.getHttpServer())
    .get('/api/v1/ai/marking')
    .set('Host', hostA)
    .set('Cookie', admin.cookies);
  assert.equal(ai.status, 404);
});
