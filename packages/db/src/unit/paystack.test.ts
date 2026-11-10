import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import { assertPaystackOutboxAdapterAllowed, resolvePaystackLiveSecret } from '../paystack.js';
import { feeInternalBypassOf } from '../fees.js';

test('live Paystack secret_ref fail-closed when missing', () => {
  assert.throws(
    () => resolvePaystackLiveSecret(null),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYSTACK_LIVE_INCOMPLETE',
  );
});

test('outbox adapter is forbidden in production', () => {
  assert.throws(
    () => assertPaystackOutboxAdapterAllowed('production'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYSTACK_OUTBOX_FORBIDDEN',
  );
  assert.doesNotThrow(() => assertPaystackOutboxAdapterAllowed('test'));
});

test('fee staff bypass only accepts named internal reasons', () => {
  assert.equal(feeInternalBypassOf(true), false);
  assert.equal(feeInternalBypassOf('yes'), false);
  assert.equal(feeInternalBypassOf('guardian_pin_checkout'), 'guardian_pin_checkout');
  assert.equal(feeInternalBypassOf('paystack_webhook'), 'paystack_webhook');
});
