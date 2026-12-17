import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import {
  DEFAULT_FEE_PAYMENT_RECORD_ROLES,
  normalizeFeePaymentRecordRoles,
} from '../fee-sod.js';

test('normalizeFeePaymentRecordRoles defaults and dedupes allowed roles', () => {
  assert.deepEqual(normalizeFeePaymentRecordRoles(null), [...DEFAULT_FEE_PAYMENT_RECORD_ROLES]);
  assert.deepEqual(normalizeFeePaymentRecordRoles(['school_admin', 'bursar', 'bursar']), [
    'school_admin',
    'bursar',
  ]);
});

test('normalizeFeePaymentRecordRoles rejects empty selection', () => {
  assert.throws(
    () => normalizeFeePaymentRecordRoles(['teacher']),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FEE_SOD_INVALID',
  );
});