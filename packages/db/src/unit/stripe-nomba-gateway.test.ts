import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  buildStripeCheckoutSessionForm,
  isStripeFixtureApiKey,
  parseStripeSignatureHeader,
  verifyStripeWebhookSignature,
  stripeHttpCreateCheckoutSession,
} from '../stripe-gateway.js';
import type { PlatformPaymentGatewayInternal } from '../platform-payment-gateways.js';
import {
  buildNombaCheckoutOrderBody,
  isNombaFixtureApiSecret,
  parseNombaMajorAmountToKobo,
  verifyNombaWebhookSignature,
  type NombaWebhookPayload,
} from '../nomba-gateway.js';

test('verifyStripeWebhookSignature', () => {
  const raw = '{"id":"evt_1"}';
  const t = '1700000000';
  const secret = 'whsec_test';
  const v1 = createHmac('sha256', secret).update(`${t}.${raw}`, 'utf8').digest('hex');
  const header = `t=${t},v1=${v1}`;
  assert.equal(
    verifyStripeWebhookSignature({ rawBody: raw, signatureHeader: header, secret }),
    true,
  );
});

test('buildStripeCheckoutSessionForm Connect destination', () => {
  const form = buildStripeCheckoutSessionForm({
    amountKobo: 50_000,
    email: 'p@test.local',
    reference: 'str_ref',
    successUrl: 'https://x/s',
    cancelUrl: 'https://x/c',
    schoolSplit: { connectedAccountId: 'acct_school', platformFeeKobo: 500 },
  });
  assert.equal(form['line_items[0][price_data][unit_amount]'], 50_000);
  assert.equal(form['payment_intent_data[transfer_data][destination]'], 'acct_school');
  assert.equal(form['payment_intent_data[application_fee_amount]'], 500);
});

test('stripe fixture init skips HTTP', async () => {
  const gw = { apiSecret: 'test_fixture' } as PlatformPaymentGatewayInternal;
  assert.equal(isStripeFixtureApiKey('test_fixture'), true);
  const init = await stripeHttpCreateCheckoutSession(gw, {
    'metadata[myskolos_reference]': 'str_x',
  });
  assert.match(init.checkoutUrl, /fixture/);
});

test('parseStripeSignatureHeader', () => {
  const p = parseStripeSignatureHeader('t=1,v1=abc');
  assert.deepEqual(p, { t: '1', v1: 'abc' });
});

test('buildNombaCheckoutOrderBody NGN major units', () => {
  const body = buildNombaCheckoutOrderBody({
    amountKobo: 10_000_00,
    email: 'p@test.local',
    reference: 'nmb_ref',
    callbackUrl: 'https://x/cb',
    schoolSplit: { subaccountId: '890022ce-bae0-45c1-9b9d-ee7872e6ca27', platformFeeKobo: null },
  });
  const order = body.order as Record<string, unknown>;
  assert.equal(order.amount, '10000.00');
  assert.equal(order.orderReference, 'nmb_ref');
});

test('parseNombaMajorAmountToKobo', () => {
  assert.equal(parseNombaMajorAmountToKobo('100.50'), 10_050);
});

test('verifyNombaWebhookSignature fixture payload', () => {
  const payload: NombaWebhookPayload = {
    event_type: 'payment_success',
    requestId: 'req-1',
    data: {
      merchant: { userId: 'u1', walletId: 'w1' },
      transaction: {
        transactionId: 'tx1',
        type: 'card',
        time: '2025-01-01T00:00:00Z',
        responseCode: '',
      },
    },
  };
  const secret = 'SampleSignatureKey123';
  const ts = '2025-01-01T00:00:01Z';
  const hashingPayload = `payment_success:req-1:u1:w1:tx1:card:2025-01-01T00:00:00Z::${ts}`;
  const sig = createHmac('sha256', secret).update(hashingPayload, 'utf8').digest('base64');
  assert.equal(
    verifyNombaWebhookSignature({
      payload,
      rawBody: '{}',
      secret,
      nombaTimestamp: ts,
      signatureHeader: sig,
    }),
    true,
  );
});

test('isNombaFixtureApiSecret', () => {
  assert.equal(isNombaFixtureApiSecret('test_fixture'), true);
});