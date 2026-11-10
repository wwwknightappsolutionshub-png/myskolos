import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AppEnv } from '@myskolos/contracts';
import { summarizeHostingReadiness } from './hosting-readiness.js';
import { applySecurityHeaders } from './security-headers.js';

const baseEnv = {
  NODE_ENV: 'development',
  APP_PUBLIC_URL: 'http://localhost:3000',
  API_INTERNAL_URL: 'http://localhost:4000',
  API_PUBLIC_URL: 'http://localhost:4000',
  CONTROL_DATABASE_URL: 'postgres://x',
  CSRF_SECRET: 'local_only_replace_with_generated_random_value',
  APP_ENCRYPTION_KEY: 'local_only_replace_with_32_byte_base64_key',
  TRUSTED_HOST_SUFFIX: '.localhost',
} as unknown as AppEnv;

test('summarizeHostingReadiness never claims production or Contabo DR', () => {
  const snap = summarizeHostingReadiness(baseEnv, {});
  assert.equal(snap.target, 'A');
  assert.equal(snap.wave, 8);
  assert.equal(snap.productionReady, false);
  assert.equal(snap.commerciallyDeployable, false);
  assert.equal(snap.classA.tlsExternal, 'NOT_VERIFIED');
  assert.equal(snap.classA.stagingHosts, 'OWNER_DECISION_REQUIRED');
  assert.equal(snap.classD.contaboStorageSku, 'DEFERRED');
  assert.equal(snap.classD.offHostRestoreDrill, 'DEFERRED');
  assert.equal(snap.listenHost, '127.0.0.1');
  assert.equal(snap.classA.appListenLoopback, 'PASS');
  assert.equal(snap.hstsArmed, false);
  assert.equal(snap.trustedHostSuffixIsLoopbackLab, true);
  assert.ok(!JSON.stringify(snap).includes('contabo.com'));
});

test('summarizeHostingReadiness arms HSTS only with trusted https proxy', () => {
  const snap = summarizeHostingReadiness(
    {
      ...baseEnv,
      APP_PUBLIC_URL: 'https://school.example.test',
      HTTPS_TRUSTED_PROXY: '1',
      TRUSTED_HOST_SUFFIX: '.example.test',
    } as AppEnv,
    {},
  );
  assert.equal(snap.appPublicUrlHttps, true);
  assert.equal(snap.hstsArmed, true);
  assert.equal(snap.classA.hsts, 'ARMED');
  assert.equal(snap.trustedHostSuffixIsLoopbackLab, false);
});

test('applySecurityHeaders sets HSTS only when proxy TLS is trusted', () => {
  const headers: Record<string, string> = {};
  const mw = applySecurityHeaders({
    ...baseEnv,
    APP_PUBLIC_URL: 'https://school.example.test',
    HTTPS_TRUSTED_PROXY: '1',
  } as AppEnv);
  mw({} as never, { setHeader: (k: string, v: string) => { headers[k] = v; } } as never, () => undefined);
  assert.match(headers['Strict-Transport-Security'] ?? '', /max-age=31536000/);

  const off: Record<string, string> = {};
  const mwOff = applySecurityHeaders(baseEnv);
  mwOff({} as never, { setHeader: (k: string, v: string) => { off[k] = v; } } as never, () => undefined);
  assert.equal(off['Strict-Transport-Security'], undefined);
});
