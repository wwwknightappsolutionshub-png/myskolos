import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PAYMENT_GATEWAY_CAPABILITIES,
  SchoolPaymentSetupGatewayFieldsSchema,
  paymentGatewayDisplayName,
} from './payment-gateway.js';

test('SchoolPaymentSetupGatewayFieldsSchema accepts gateway view', () => {
  const parsed = SchoolPaymentSetupGatewayFieldsSchema.safeParse({
    gatewayProvider: 'paystack',
    gatewayStatus: 'not_configured',
    acceptOnlinePayments: false,
    onlinePaymentsLabel: 'Coming soon — online card checkout is not configured yet',
  });
  assert.equal(parsed.success, true);
});

test('paymentGatewayDisplayName labels providers', () => {
  assert.equal(paymentGatewayDisplayName('bachs'), 'Bachs');
  assert.equal(paymentGatewayDisplayName('paystack'), 'Paystack (legacy)');
  assert.equal(paymentGatewayDisplayName('manual'), 'Manual / offline');
});

test('catalog providers have checkout implemented', () => {
  for (const id of ['bachs', 'flutterwave', 'stripe', 'nomba'] as const) {
    assert.equal(PAYMENT_GATEWAY_CAPABILITIES[id].phaseACheckoutImplemented, true);
  }
});