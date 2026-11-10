import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import { normalizeStaffBankDetails } from '../staff.js';

test('staff bank details require a 10-digit account number together', () => {
  const ok = normalizeStaffBankDetails({
    bankName: 'Access Bank',
    accountName: 'Ada Staff',
    accountNumber: '0123456789',
  });
  assert.equal(ok.accountNumber, '0123456789');
  assert.deepEqual(
    normalizeStaffBankDetails({ bankName: null, accountName: null, accountNumber: null }),
    { bankName: null, accountName: null, accountNumber: null },
  );
  assert.throws(
    () =>
      normalizeStaffBankDetails({
        bankName: 'Access Bank',
        accountName: 'Ada Staff',
        accountNumber: '123',
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'STAFF_BANK_ACCOUNT_INVALID',
  );
  assert.throws(
    () =>
      normalizeStaffBankDetails({
        bankName: 'Access Bank',
        accountName: null,
        accountNumber: '0123456789',
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'STAFF_BANK_INCOMPLETE',
  );
});
