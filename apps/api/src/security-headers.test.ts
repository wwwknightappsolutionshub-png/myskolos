import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AppEnv } from '@myskolos/contracts';
import { corsExposedHeaders, resolveListenHost } from './security-headers.js';

const baseEnv = {
  NODE_ENV: 'development',
  APP_PUBLIC_URL: 'http://localhost:3000',
  API_INTERNAL_URL: 'http://localhost:4000',
  API_PUBLIC_URL: 'http://localhost:4000',
  CONTROL_DATABASE_URL: 'postgres://x',
  CSRF_SECRET: 'local_only_replace_with_generated_random_value',
  APP_ENCRYPTION_KEY: 'local_only_replace_with_32_byte_base64_key',
} as unknown as AppEnv;

test('corsExposedHeaders hides test reset token in production', () => {
  assert.deepEqual(
    corsExposedHeaders({ ...baseEnv, NODE_ENV: 'production' }, { TEST_EXPOSE_RESET_TOKENS: '1' }),
    [],
  );
});

test('corsExposedHeaders allows test reset token only outside production with flag', () => {
  assert.deepEqual(
    corsExposedHeaders({ ...baseEnv, NODE_ENV: 'test' }, { TEST_EXPOSE_RESET_TOKENS: '1' }),
    ['X-Test-Reset-Token', 'X-Test-Magic-Link-Token'],
  );
  assert.deepEqual(corsExposedHeaders({ ...baseEnv, NODE_ENV: 'test' }, {}), []);
});

test('resolveListenHost defaults to loopback and refuses public bind', () => {
  assert.equal(resolveListenHost({ ...baseEnv, API_LISTEN_HOST: undefined }), '127.0.0.1');
  assert.throws(
    () => resolveListenHost({ ...baseEnv, API_LISTEN_HOST: '0.0.0.0' }, {}),
    /ALLOW_PUBLIC_LISTEN/,
  );
  assert.equal(
    resolveListenHost({ ...baseEnv, API_LISTEN_HOST: '0.0.0.0' }, { ALLOW_PUBLIC_LISTEN: '1' }),
    '0.0.0.0',
  );
});
