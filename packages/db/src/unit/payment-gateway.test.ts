import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSchoolPaymentGatewayFromFacts } from '../payment-gateway.js';

test('resolveSchoolPaymentGatewayFromFacts: Bachs test when platform + school ready', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: 'bachs',
    platformReady: true,
    platformMode: 'test',
    school: {
      acceptOnlinePayments: true,
      bachsDestinationAccountId: 'acct_lab99',
      flutterwaveSubaccountId: null,
      stripeConnectedAccountId: null,
      nombaSubaccountId: null,
      acceptPaystack: false,
      paystackSubaccountCode: null,
    },
  });
  assert.equal(g.gatewayProvider, 'bachs');
  assert.equal(g.gatewayStatus, 'test');
  assert.equal(g.acceptOnlinePayments, true);
});

test('resolveSchoolPaymentGatewayFromFacts: legacy paystack when no platform default', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: null,
    platformReady: false,
    platformMode: null,
    school: {
      acceptOnlinePayments: false,
      bachsDestinationAccountId: null,
      flutterwaveSubaccountId: null,
      stripeConnectedAccountId: null,
      nombaSubaccountId: null,
      acceptPaystack: true,
      paystackSubaccountCode: 'ACCT_test123',
    },
    paystackLegacy: { adapter: 'outbox', secretConfigured: true },
  });
  assert.equal(g.gatewayProvider, 'paystack');
  assert.equal(g.acceptOnlinePayments, true);
});

test('resolveSchoolPaymentGatewayFromFacts: bank-only does not enable checkout', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: 'bachs',
    platformReady: true,
    platformMode: 'test',
    school: {
      acceptOnlinePayments: false,
      bachsDestinationAccountId: 'acct_x',
      flutterwaveSubaccountId: null,
      stripeConnectedAccountId: null,
      nombaSubaccountId: null,
      acceptPaystack: false,
      paystackSubaccountCode: null,
    },
  });
  assert.equal(g.acceptOnlinePayments, false);
});