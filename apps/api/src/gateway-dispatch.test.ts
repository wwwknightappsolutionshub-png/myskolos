import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSchoolPaymentGatewayFromFacts } from '@myskolos/db';

const schoolBase = {
  acceptPaystack: false,
  paystackSubaccountCode: null,
  bachsDestinationAccountId: null,
  flutterwaveSubaccountId: null,
  stripeConnectedAccountId: null,
  nombaSubaccountId: null,
};

test('stripe resolver enables checkout when connector ready', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: 'stripe',
    platformReady: true,
    platformMode: 'test',
    school: {
      ...schoolBase,
      acceptOnlinePayments: true,
      stripeConnectedAccountId: 'acct_school99',
    },
  });
  assert.equal(g.acceptOnlinePayments, true);
});

test('nomba resolver enables checkout when connector ready', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: 'nomba',
    platformReady: true,
    platformMode: 'test',
    school: {
      ...schoolBase,
      acceptOnlinePayments: true,
      nombaSubaccountId: '890022ce-bae0-45c1-9b9d-ee7872e6ca27',
    },
  });
  assert.equal(g.acceptOnlinePayments, true);
});

test('nomba incomplete connector stays not configured', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: 'nomba',
    platformReady: true,
    platformMode: 'test',
    school: { ...schoolBase, acceptOnlinePayments: true, nombaSubaccountId: null },
  });
  assert.equal(g.acceptOnlinePayments, false);
});