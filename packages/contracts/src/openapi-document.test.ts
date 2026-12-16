import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildOpenApiDocument, listOpenApiOperations } from './openapi-document.js';
import { openApiComponentSchemas, requestBodySchemaByOperation } from './openapi-schemas.js';

test('OpenAPI builder covers supplied routes without inventing extras', () => {
  const routes = [
    { method: 'GET', path: '/api/v1/health/live' },
    { method: 'POST', path: '/api/v1/auth/session' },
    { method: 'GET', path: '/api/v1/students' },
    { method: 'POST', path: '/api/v1/fees/schedules' },
    { method: 'POST', path: '/api/v1/payroll/runs/{runId}/finalize' },
  ];
  const doc = buildOpenApiDocument(routes) as {
    paths: Record<
      string,
      Record<string, { requestBody?: unknown; security?: unknown[]; summary?: string }>
    >;
    'x-myskolos-route-count': number;
  };
  const ops = listOpenApiOperations(doc);
  assert.equal(ops.length, routes.length);
  assert.equal(doc['x-myskolos-route-count'], routes.length);
  assert.ok(doc.paths['/api/v1/auth/session']!.post!.requestBody);
  assert.deepEqual(doc.paths['/api/v1/auth/session']!.post!.security, []);
  assert.ok(
    (doc.paths['/api/v1/students']!.get!.security?.[0] as { schoolSessionCookie?: string[] })
      ?.schoolSessionCookie,
  );
  assert.match(
    String(doc.paths['/api/v1/payroll/runs/{runId}/finalize']!.post!.summary),
    /second school_admin|submit payroll/i,
  );
  const ids = ops.map((o) => o.operationId);
  assert.equal(new Set(ids).size, ids.length);
});

test('component schemas include Problem and key request contracts', () => {
  assert.ok(openApiComponentSchemas.Problem);
  assert.ok(openApiComponentSchemas.FeeScheduleCreate);
  assert.ok(openApiComponentSchemas.MfaChallengeTotp);
  assert.equal(requestBodySchemaByOperation['POST /api/v1/fees/schedules'], 'FeeScheduleCreate');
  assert.equal(requestBodySchemaByOperation['POST /api/v1/auth/session'], 'SchoolLoginRequest');
  assert.equal(
    requestBodySchemaByOperation['POST /api/v1/school/payment-setup/request'],
    'PaymentSetupRequest',
  );
  assert.ok(openApiComponentSchemas.PaymentSetupBank);
});

test('deferred capabilities are not invented as operational paths', () => {
  const doc = buildOpenApiDocument([{ method: 'GET', path: '/api/v1/health/live' }]) as {
    paths: Record<string, unknown>;
    info: { description: string };
  };
  const paths = Object.keys(doc.paths);
  assert.ok(!paths.some((p) => p.includes('/auth/register')));
  assert.ok(!paths.some((p) => p.includes('/webhooks')));
  assert.ok(!paths.some((p) => p.includes('/exports')));
  assert.ok(!paths.some((p) => p.includes('/hr/admin')));
  assert.match(String(doc.info.description), /No public registration/i);
});
