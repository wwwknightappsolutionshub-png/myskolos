import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSecretRef } from '../secrets.js';

test('resolveSecretRef reads env refs', () => {
  const value = resolveSecretRef('env:MY_SECRET', { MY_SECRET: 'abc' });
  assert.equal(value, 'abc');
});

test('resolveSecretRef rejects inline password in production', () => {
  assert.throws(() => resolveSecretRef('password:x', { NODE_ENV: 'production' }));
});

test('resolveSecretRef blocks arbitrary file paths in production', () => {
  assert.throws(
    () =>
      resolveSecretRef('file:/etc/passwd', {
        NODE_ENV: 'production',
        DEMO_CREDENTIALS_PATH: '/data/demo-credentials/credentials.json',
      }),
    /outside allowed tenant secrets directory/,
  );
});
