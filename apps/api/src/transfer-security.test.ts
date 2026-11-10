import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import {
  assertPinCheckRateAllowed,
  assertUploadRateAllowed,
  resetPinCheckRateLimitForTests,
  resetUploadRateLimitForTests,
  resolvePinCheckRatePerMinute,
  resolveUploadRatePerHour,
} from './transfer-security.js';

test('resolveUploadRatePerHour defaults to 60 and accepts positive ints', () => {
  assert.equal(resolveUploadRatePerHour({}), 60);
  assert.equal(resolveUploadRatePerHour({ FILE_UPLOAD_RATE_PER_HOUR: '3' }), 3);
  assert.equal(resolveUploadRatePerHour({ FILE_UPLOAD_RATE_PER_HOUR: '0' }), 60);
  assert.equal(resolveUploadRatePerHour({ FILE_UPLOAD_RATE_PER_HOUR: 'nope' }), 60);
});

test('assertUploadRateAllowed allows up to limit then fails closed', () => {
  resetUploadRateLimitForTests();
  const env = { FILE_UPLOAD_RATE_PER_HOUR: '2' };
  assertUploadRateAllowed('tenant-a', 'acct-1', env);
  assertUploadRateAllowed('tenant-a', 'acct-1', env);
  assert.throws(
    () => assertUploadRateAllowed('tenant-a', 'acct-1', env),
    (err: unknown) =>
      err instanceof ForbiddenException &&
      (err.getResponse() as { code?: string }).code === 'UPLOAD_RATE_LIMITED',
  );
  // Different account keeps its own bucket.
  assertUploadRateAllowed('tenant-a', 'acct-2', env);
});

test('assertPinCheckRateAllowed rate-limits public result checks', () => {
  resetPinCheckRateLimitForTests();
  assert.equal(resolvePinCheckRatePerMinute({}), 20);
  const env = { RESULT_PIN_CHECK_RATE_PER_MINUTE: '2' };
  assertPinCheckRateAllowed('school.a.test', '1.2.3.4', env);
  assertPinCheckRateAllowed('school.a.test', '1.2.3.4', env);
  assert.throws(
    () => assertPinCheckRateAllowed('school.a.test', '1.2.3.4', env),
    (err: unknown) =>
      err instanceof ForbiddenException &&
      (err.getResponse() as { code?: string }).code === 'PIN_CHECK_RATE_LIMITED',
  );
  assertPinCheckRateAllowed('school.a.test', '9.9.9.9', env);
});
