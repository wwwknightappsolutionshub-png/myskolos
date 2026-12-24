import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadEnv } from './env.js';

test('loadEnv accepts valid local placeholders', () => {
  const env = loadEnv({
    NODE_ENV: 'test',
    APP_PUBLIC_URL: 'http://localhost:3000',
    API_INTERNAL_URL: 'http://localhost:4000',
    API_PUBLIC_URL: 'http://localhost:4000',
    CONTROL_DATABASE_URL: 'postgres://school_dev:x@localhost:5432/school_control',
    CSRF_SECRET: 'local_only_replace_with_generated_random_value',
    APP_ENCRYPTION_KEY: 'local_only_replace_with_32_byte_base64_key',
  });
  assert.equal(env.TRUSTED_HOST_SUFFIX, '.localhost');
  assert.equal(env.PAYMENT_PROVIDER, 'manual');
  assert.equal(env.PLATFORM_SESSION_COOKIE_NAME, 'platform_session');
  assert.equal(env.PLATFORM_MFA_CHALLENGE_COOKIE_NAME, 'ms_platform_mfa_challenge');
  assert.equal(env.SESSION_IDLE_TIMEOUT_MINUTES, 5);
});

test('loadEnv fails closed when CONTROL_DATABASE_URL missing', () => {
  assert.throws(
    () =>
      loadEnv({
        APP_PUBLIC_URL: 'http://localhost:3000',
        API_INTERNAL_URL: 'http://localhost:4000',
        API_PUBLIC_URL: 'http://localhost:4000',
        CSRF_SECRET: 'local_only_replace_with_generated_random_value',
        APP_ENCRYPTION_KEY: 'local_only_replace_with_32_byte_base64_key',
      }),
    /Environment validation failed/,
  );
});

const base = {
  APP_PUBLIC_URL: 'http://localhost:3000',
  API_INTERNAL_URL: 'http://localhost:4000',
  API_PUBLIC_URL: 'http://localhost:4000',
  CONTROL_DATABASE_URL: 'postgres://school_dev:x@localhost:5432/school_control',
  CSRF_SECRET: 'local_only_replace_with_generated_random_value',
  APP_ENCRYPTION_KEY: 'local_only_replace_with_32_byte_base64_key',
} as const;

/** Production/staging-shaped URLs — no invented live hostname claim; example.test only. */
const prodBase = {
  ...base,
  APP_PUBLIC_URL: 'https://app.example.test',
  API_INTERNAL_URL: 'http://127.0.0.1:4000',
  API_PUBLIC_URL: 'https://api.example.test',
  TRUSTED_HOST_SUFFIX: '.example.test',
  WEB_ORIGIN_ALLOWLIST: 'https://app.example.test',
  FILE_SCANNER: 'orchestrated',
  MARKETING_CONTACT_INGEST_SECRET: 'abcdefghijklmnopqrstuvwxyz123456',
} as const;

test('production rejects FILE_SCANNER unavailable and test_fixture', () => {
  assert.throws(
    () => loadEnv({ ...prodBase, NODE_ENV: 'production', FILE_SCANNER: 'unavailable' }),
    /FILE_SCANNER/,
  );
  assert.throws(
    () => loadEnv({ ...prodBase, NODE_ENV: 'production', FILE_SCANNER: 'test_fixture' }),
    /FILE_SCANNER/,
  );
});

test('production accepts FILE_SCANNER orchestrated with https public URLs', () => {
  const env = loadEnv({ ...prodBase, NODE_ENV: 'production' });
  assert.equal(env.FILE_SCANNER, 'orchestrated');
});

test('production rejects missing marketing contact ingest secret', () => {
  const { MARKETING_CONTACT_INGEST_SECRET: _drop, ...without } = prodBase;
  assert.throws(
    () => loadEnv({ ...without, NODE_ENV: 'production' }),
    /MARKETING_CONTACT_INGEST_SECRET/,
  );
});

test('production rejects http public URLs and localhost host suffix', () => {
  assert.throws(
    () =>
      loadEnv({
        ...base,
        NODE_ENV: 'production',
        FILE_SCANNER: 'orchestrated',
        WEB_ORIGIN_ALLOWLIST: 'http://localhost:3000',
      }),
    /https/,
  );
  assert.throws(
    () =>
      loadEnv({
        ...prodBase,
        NODE_ENV: 'production',
        TRUSTED_HOST_SUFFIX: '.localhost',
      }),
    /TRUSTED_HOST_SUFFIX/,
  );
});

test('staging profile requires origin allowlist', () => {
  assert.throws(
    () =>
      loadEnv({
        ...prodBase,
        NODE_ENV: 'development',
        DEPLOYMENT_PROFILE: 'staging',
        WEB_ORIGIN_ALLOWLIST: '',
      }),
    /WEB_ORIGIN_ALLOWLIST/,
  );
});

test('non-production may use unavailable default', () => {
  const env = loadEnv({ ...base, NODE_ENV: 'development' });
  assert.equal(env.FILE_SCANNER, 'unavailable');
});

test('production rejects debug and trace logging', () => {
  assert.throws(
    () => loadEnv({ ...prodBase, NODE_ENV: 'production', LOG_LEVEL: 'debug' }),
    /LOG_LEVEL/,
  );
  assert.throws(
    () => loadEnv({ ...prodBase, NODE_ENV: 'production', LOG_LEVEL: 'trace' }),
    /LOG_LEVEL/,
  );
});

test('production accepts info logging', () => {
  const env = loadEnv({ ...prodBase, NODE_ENV: 'production', LOG_LEVEL: 'info' });
  assert.equal(env.LOG_LEVEL, 'info');
});

test('development may use debug logging', () => {
  const env = loadEnv({ ...base, NODE_ENV: 'development', LOG_LEVEL: 'debug' });
  assert.equal(env.LOG_LEVEL, 'debug');
});

test('production rejects TEST_EXPOSE_RESET_TOKENS=1', () => {
  assert.throws(
    () =>
      loadEnv({
        ...prodBase,
        NODE_ENV: 'production',
        TEST_EXPOSE_RESET_TOKENS: '1',
      }),
    /TEST_EXPOSE_RESET_TOKENS/,
  );
});

test('non-production may set TEST_EXPOSE_RESET_TOKENS=1 for lab tests', () => {
  const env = loadEnv({
    ...base,
    NODE_ENV: 'test',
    TEST_EXPOSE_RESET_TOKENS: '1',
  });
  assert.equal(env.NODE_ENV, 'test');
});
