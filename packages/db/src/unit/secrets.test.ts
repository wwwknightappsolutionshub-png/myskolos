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
