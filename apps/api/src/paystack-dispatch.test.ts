import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '@myskolos/db';
import {
  signPaystackBody,
  verifyPaystackSignature,
  PAYSTACK_OUTBOX_HMAC_LAB,
  assertPaystackWebhookAmount,
} from './paystack-dispatch.js';

test('Paystack HMAC rejects a truncated or wrong signature', () => {
  const raw = JSON.stringify({ event: 'charge.success', data: { reference: 'msk1', amount: 100 } });
  const good = signPaystackBody(raw, PAYSTACK_OUTBOX_HMAC_LAB);
  assert.equal(verifyPaystackSignature(raw, good, PAYSTACK_OUTBOX_HMAC_LAB), true);
  assert.equal(verifyPaystackSignature(raw, good.slice(0, 8), PAYSTACK_OUTBOX_HMAC_LAB), false);
  assert.equal(verifyPaystackSignature(raw, good, 'other-secret'), false);
  assert.equal(verifyPaystackSignature(raw, undefined, PAYSTACK_OUTBOX_HMAC_LAB), false);
});

test('Paystack webhook amount is required and must match checkout kobo', () => {
  assert.doesNotThrow(() => assertPaystackWebhookAmount(50000, 50000));
  assert.throws(
    () => assertPaystackWebhookAmount(undefined, 50000),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYSTACK_AMOUNT_MISMATCH',
  );
  assert.throws(
    () => assertPaystackWebhookAmount(0, 50000),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYSTACK_AMOUNT_MISMATCH',
  );
  assert.throws(
    () => assertPaystackWebhookAmount(1, 50000),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYSTACK_AMOUNT_MISMATCH',
  );
});
