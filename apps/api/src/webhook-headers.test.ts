import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { requireWebhookHeader } from './webhook-headers.js';

test('requireWebhookHeader rejects missing values', () => {
  assert.throws(
    () => requireWebhookHeader(undefined, 'TEST_SIG_REQUIRED'),
    (err: unknown) => {
      assert.ok(err instanceof BadRequestException);
      assert.equal((err.getResponse() as { code: string }).code, 'TEST_SIG_REQUIRED');
      return true;
    },
  );
  assert.throws(() => requireWebhookHeader('   ', 'TEST_SIG_REQUIRED'));
});

test('requireWebhookHeader returns trimmed header', () => {
  assert.equal(requireWebhookHeader('  abc  ', 'TEST_SIG_REQUIRED'), 'abc');
  assert.equal(requireWebhookHeader(['  xyz '], 'TEST_SIG_REQUIRED'), 'xyz');
});