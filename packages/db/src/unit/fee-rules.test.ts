import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FEE_CURRENCY,
  PAYMENT_METHODS,
  asKobo,
  computeDiscountKobo,
  feeAccountStatusOf,
  settlementOf,
} from '../fees.js';
import { TenantAccessError } from '../errors.js';

test('kobo amounts are integers; NGN is the launch currency default', () => {
  assert.equal(FEE_CURRENCY, 'NGN');
  assert.deepEqual([...PAYMENT_METHODS], ['cash', 'bank_transfer', 'pos', 'other']);
  assert.equal(asKobo(0, 'x'), 0);
  assert.equal(asKobo(150050, 'x'), 150050);
  assert.throws(
    () => asKobo(1.5, 'x'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'MONEY_INVALID',
  );
  assert.throws(
    () => asKobo(-1, 'x'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'MONEY_INVALID',
  );
});

test('settlement is derived from allocated kobo, not a client status', () => {
  assert.equal(settlementOf(10000, 0), 'unpaid');
  assert.equal(settlementOf(10000, 4000), 'partial');
  assert.equal(settlementOf(10000, 10000), 'paid');
});

test('fee account status prefers paid, then promise, then owing', () => {
  assert.equal(
    feeAccountStatusOf({ status: 'voided', settlement: 'unpaid', promisedPayOn: null }),
    'voided',
  );
  assert.equal(
    feeAccountStatusOf({ status: 'issued', settlement: 'paid', promisedPayOn: '2026-11-01' }),
    'fully_paid',
  );
  assert.equal(
    feeAccountStatusOf({ status: 'issued', settlement: 'partial', promisedPayOn: '2026-11-01' }),
    'promised',
  );
  assert.equal(
    feeAccountStatusOf({ status: 'issued', settlement: 'unpaid', promisedPayOn: null }),
    'owing',
  );
});

test('fixed and percent discounts use integer kobo and cannot exceed gross', () => {
  assert.equal(computeDiscountKobo(10_000, 'fixed', 2_500), 2_500);
  assert.equal(computeDiscountKobo(10_000, 'percent', 10), 1_000);
  assert.equal(computeDiscountKobo(999, 'percent', 10), 99);
  assert.throws(
    () => computeDiscountKobo(1000, 'fixed', 1001),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'DISCOUNT_EXCEEDS_GROSS',
  );
  assert.throws(
    () => computeDiscountKobo(1000, 'percent', 0),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'DISCOUNT_INVALID',
  );
  assert.throws(
    () => computeDiscountKobo(1000, 'percent', 101),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'DISCOUNT_INVALID',
  );
});
