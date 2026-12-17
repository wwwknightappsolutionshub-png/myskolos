import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac } from 'node:crypto';
import {
  buildBachsCheckoutBody,
  isBachsFixtureApiKey,
  koboToNgnDecimal,
  parseBachsSignatureV2,
  verifyBachsWebhookSignature,
  bachsHttpRetrieveCheckoutSession,
  bachsRetrieveIndicatesPaid,
} from '../bachs-gateway.js';
import {
  buildFlutterwavePaymentBody,
  isFlutterwaveFixtureApiKey,
  verifyFlutterwaveVerifHash,
  flutterwaveHttpCreatePayment,
} from '../flutterwave-gateway.js';
import type { PlatformPaymentGatewayInternal } from '../platform-payment-gateways.js';
import { resolveSchoolPaymentGatewayFromFacts } from '../payment-gateway.js';
import { sealProviderCredential } from '../provider-credential-security.js';

test('koboToNgnDecimal formats NGN major units', () => {
  assert.equal(koboToNgnDecimal(5050), '50.50');
});

test('buildBachsCheckoutBody transfer_amount uses transfer_data.amount', () => {
  const body = buildBachsCheckoutBody({
    amountKobo: 200_00,
    email: 'parent@test.local',
    reference: 'bachs_ref2',
    successUrl: 'https://school.test/success',
    cancelUrl: 'https://school.test/cancel',
    schoolSplit: {
      destinationAccountId: 'acct_school123',
      splitMode: 'transfer_amount',
      transferAmountKobo: 150_00,
      platformFeeKobo: null,
    },
  });
  assert.equal((body.transfer_data as { account: string; amount?: string }).account, 'acct_school123');
  assert.equal((body.transfer_data as { amount?: string }).amount, '150.00');
});

test('buildBachsCheckoutBody uses pricing and transfer_data', () => {
  const body = buildBachsCheckoutBody({
    amountKobo: 100_00,
    email: 'parent@test.local',
    reference: 'bachs_ref',
    successUrl: 'https://school.test/success',
    cancelUrl: 'https://school.test/cancel',
    schoolSplit: {
      destinationAccountId: 'acct_school123',
      splitMode: 'platform_fee',
      transferAmountKobo: null,
      platformFeeKobo: 500,
    },
  });
  assert.equal((body.pricing as { currency: string }).currency, 'NGN');
  assert.equal((body.transfer_data as { account: string }).account, 'acct_school123');
  assert.equal(body.platform_fee, '5.00');
});

test('verifyBachsWebhookSignature matches Bachs HMAC scheme', () => {
  const raw = '{"id":"evt_1"}';
  const t = '1700000000';
  const secret = 'whsec_test';
  const sig = createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  assert.equal(
    verifyBachsWebhookSignature({ rawBody: raw, timestamp: t, signatureHex: sig, secret }),
    true,
  );
});

test('parseBachsSignatureV2', () => {
  const p = parseBachsSignatureV2('t=123,v1=abc');
  assert.deepEqual(p, { t: '123', v1: 'abc' });
});

test('isBachsFixtureApiKey', () => {
  assert.equal(isBachsFixtureApiKey('test_fixture'), true);
});

test('bachsRetrieveIndicatesPaid', () => {
  assert.equal(
    bachsRetrieveIndicatesPaid({ status: 'completed', paymentStatus: 'succeeded' }),
    true,
  );
  assert.equal(
    bachsRetrieveIndicatesPaid({ status: 'completed', paymentStatus: null }),
    true,
  );
  assert.equal(
    bachsRetrieveIndicatesPaid({ status: 'open', paymentStatus: null }),
    false,
  );
  assert.equal(
    bachsRetrieveIndicatesPaid({ status: 'completed', paymentStatus: 'failed' }),
    false,
  );
});

test('bachsHttpRetrieveCheckoutSession fixture skips HTTP', async () => {
  const gw = { apiSecret: 'test_fixture', mode: 'test' } as PlatformPaymentGatewayInternal;
  const r = await bachsHttpRetrieveCheckoutSession(gw, 'chk_fixture_abc');
  assert.equal(r.paymentSucceeded, true);
  assert.equal(r.currency, 'NGN');
});

test('sealProviderCredential never returns plaintext', () => {
  process.env.APP_ENCRYPTION_KEY = 'unit-test-encryption-key-32b';
  const sealed = sealProviderCredential('sk_test_bachs_not_real');
  assert.match(sealed, /^v1\$/);
});

test('resolveSchoolPaymentGatewayFromFacts: Bachs ready', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: 'bachs',
    platformReady: true,
    platformMode: 'test',
    school: {
      acceptOnlinePayments: true,
      acceptPaystack: false,
      paystackSubaccountCode: null,
      bachsDestinationAccountId: 'acct_abc12345',
      flutterwaveSubaccountId: null,
      stripeConnectedAccountId: null,
      nombaSubaccountId: null,
    },
  });
  assert.equal(g.gatewayProvider, 'bachs');
  assert.equal(g.gatewayStatus, 'test');
  assert.equal(g.acceptOnlinePayments, true);
});

test('resolveSchoolPaymentGatewayFromFacts: flutterwave enables checkout when connector ready', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: 'flutterwave',
    platformReady: true,
    platformMode: 'test',
    school: {
      acceptOnlinePayments: true,
      acceptPaystack: false,
      paystackSubaccountCode: null,
      bachsDestinationAccountId: null,
      flutterwaveSubaccountId: 'RS_schoolsplit01',
      stripeConnectedAccountId: null,
      nombaSubaccountId: null,
    },
  });
  assert.equal(g.gatewayProvider, 'flutterwave');
  assert.equal(g.acceptOnlinePayments, true);
});

test('resolveSchoolPaymentGatewayFromFacts: flutterwave stub when school connector incomplete', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: 'flutterwave',
    platformReady: true,
    platformMode: 'test',
    school: {
      acceptOnlinePayments: true,
      acceptPaystack: false,
      paystackSubaccountCode: null,
      bachsDestinationAccountId: null,
      flutterwaveSubaccountId: null,
      stripeConnectedAccountId: null,
      nombaSubaccountId: null,
    },
  });
  assert.equal(g.acceptOnlinePayments, false);
});

test('verifyFlutterwaveVerifHash constant-time compare', () => {
  assert.equal(verifyFlutterwaveVerifHash('secret_hash', 'secret_hash'), true);
  assert.equal(verifyFlutterwaveVerifHash('wrong', 'secret_hash'), false);
});

test('buildFlutterwavePaymentBody includes subaccounts split', () => {
  const body = buildFlutterwavePaymentBody({
    amountKobo: 250_00,
    email: 'parent@test.local',
    reference: 'flw_ref',
    redirectUrl: 'https://school.test/done',
    schoolSplit: { subaccountId: 'RS_split99', platformFeeKobo: 500 },
  });
  assert.equal(body.amount, '250.00');
  const subs = body.subaccounts as Array<Record<string, unknown>>;
  assert.ok(subs[0]);
  assert.equal(subs[0]!.id, 'RS_split99');
  assert.equal(subs[0]!.transaction_charge_type, 'flat_subaccount');
});

test('flutterwaveHttpCreatePayment fixture skips HTTP', async () => {
  const gw = {
    apiSecret: 'test_fixture',
  } as PlatformPaymentGatewayInternal;
  assert.equal(isFlutterwaveFixtureApiKey('test_fixture'), true);
  const init = await flutterwaveHttpCreatePayment(gw, { tx_ref: 'flw_x' });
  assert.match(init.checkoutUrl, /fixture/);
});

test('resolveSchoolPaymentGatewayFromFacts: coming soon label when not configured', () => {
  const g = resolveSchoolPaymentGatewayFromFacts({
    platformProvider: 'bachs',
    platformReady: false,
    platformMode: null,
    school: {
      acceptOnlinePayments: false,
      acceptPaystack: false,
      paystackSubaccountCode: null,
      bachsDestinationAccountId: null,
      flutterwaveSubaccountId: null,
      stripeConnectedAccountId: null,
      nombaSubaccountId: null,
    },
  });
  assert.match(g.onlinePaymentsLabel, /Coming soon/i);
});