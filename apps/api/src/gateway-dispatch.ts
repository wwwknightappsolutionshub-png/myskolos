/**
 * Platform default payment gateway dispatch (Phase A + v1.1 Flutterwave 2026-12-17).
 * Catalog providers (bachs, flutterwave, stripe, nomba) = full checkout when configured.
 * Paystack legacy path retained when no platform_payment_gateways default is set.
 */
import type { Pool, PoolClient } from 'pg';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  assertSchoolOnlineCheckoutAllowed,
  buildBachsCheckoutBody,
  bachsHttpCreateCheckout,
  bachsHttpRetrieveCheckoutSession,
  createBachsCheckoutRow,
  getBachsCheckoutByBachsId,
  getBachsCheckoutByReference,
  getDefaultPlatformPaymentGateway,
  markBachsCheckoutInitialized,
  markBachsCheckoutPaid,
  markSaasSubscriptionPaidPaystack,
  parseBachsAmountToKobo,
  parseBachsSignatureV2,
  recordBachsEvent,
  readSchoolGatewayConnector,
  verifyBachsWebhookSignature,
  applyBachsSchoolSettlement,
  type BachsCheckout,
  type BachsCheckoutKind,
  type BachsSchoolSplit,
  buildFlutterwavePaymentBody,
  createFlutterwaveCheckoutRow,
  flutterwaveHttpCreatePayment,
  flutterwaveEventDedupeId,
  getFlutterwaveCheckoutByReference,
  markFlutterwaveCheckoutInitialized,
  markFlutterwaveCheckoutPaid,
  parseFlutterwaveAmountToKobo,
  recordFlutterwaveEvent,
  verifyFlutterwaveVerifHash,
  applyFlutterwaveSchoolSettlement,
  type FlutterwaveCheckout,
  type FlutterwaveCheckoutKind,
  type FlutterwaveSchoolSplit,
  flutterwaveHttpVerifyTransaction,
  buildStripeCheckoutSessionForm,
  createStripeCheckoutRow,
  getStripeCheckoutByReference,
  markStripeCheckoutInitialized,
  markStripeCheckoutPaid,
  markSaasFromStripeCheckout,
  recordStripeEvent,
  stripeHttpCreateCheckoutSession,
  stripeHttpRetrieveCheckoutSession,
  verifyStripeWebhookSignature,
  applyStripeSchoolSettlement,
  type StripeCheckout,
  type StripeCheckoutKind,
  type StripeSchoolSplit,
  buildNombaCheckoutOrderBody,
  createNombaCheckoutRow,
  getNombaCheckoutByReference,
  markNombaCheckoutInitialized,
  markNombaCheckoutPaid,
  markSaasFromNombaCheckout,
  nombaHttpCreateCheckoutOrder,
  nombaHttpVerifyTransaction,
  recordNombaEvent,
  verifyNombaWebhookSignature,
  applyNombaSchoolSettlement,
  type NombaCheckout,
  type NombaCheckoutKind,
  type NombaSchoolSplit,
  type NombaWebhookPayload,
} from '@myskolos/db';
import { initializePaystackCheckout } from './paystack-dispatch.js';
import type { PaystackCheckout } from '@myskolos/db';

export type OnlineCheckoutResult = (
  | PaystackCheckout
  | BachsCheckout
  | FlutterwaveCheckout
  | StripeCheckout
  | NombaCheckout
) & {
  authorizationUrl?: string | null;
};

function withAuthorizationUrl<T extends { checkoutUrl?: string | null; authorizationUrl?: string | null }>(
  checkout: T,
): T & { authorizationUrl: string | null } {
  const url = checkout.checkoutUrl ?? checkout.authorizationUrl ?? null;
  return { ...checkout, authorizationUrl: url };
}

export async function initializeOnlineCheckout(
  controlPool: Pool,
  input: {
    tenantId: string;
    kind:
      | BachsCheckoutKind
      | FlutterwaveCheckoutKind
      | StripeCheckoutKind
      | NombaCheckoutKind
      | 'payroll_payout';
    amountKobo: number;
    email: string;
    schoolInvoiceId?: string | null;
    schoolStudentId?: string | null;
    schoolPinSaleId?: string | null;
    schoolPayrollRunId?: string | null;
    saasSubscriptionId?: string | null;
    initiatedBySchoolAccountId?: string | null;
    initiatedByPlatformAccountId?: string | null;
    successUrl: string;
    cancelUrl: string;
  },
  schoolClient?: PoolClient,
): Promise<OnlineCheckoutResult> {
  const def = await getDefaultPlatformPaymentGateway(controlPool);
  if (schoolClient && input.kind !== 'saas_subscription') {
    await assertSchoolOnlineCheckoutAllowed(controlPool, schoolClient);
  }
  if (!def) {
    if (input.kind === 'payroll_payout') {
      return initializePaystackCheckout(
        controlPool,
        { ...input, kind: 'payroll_payout' },
        schoolClient,
      );
    }
    return initializePaystackCheckout(
      controlPool,
      { ...input, kind: input.kind as BachsCheckoutKind },
      schoolClient,
    );
  }
  if (input.kind === 'payroll_payout') {
    throw new TenantAccessError(
      'GATEWAY_CHECKOUT_NOT_IMPLEMENTED',
      'Payroll payout remains offline / Paystack legacy in Phase A',
    );
  }

  if (def.provider === 'flutterwave') {
    if (def.status !== 'ready' || !def.apiSecret) {
      throw new TenantAccessError('FLUTTERWAVE_NOT_CONFIGURED', 'Flutterwave gateway is not ready');
    }
    let schoolSplit: FlutterwaveSchoolSplit | null = null;
    if (schoolClient && input.kind !== 'saas_subscription') {
      const connector = await readSchoolGatewayConnector(schoolClient);
      if (!connector.acceptOnlinePayments || !connector.flutterwaveSubaccountId) {
        throw new TenantAccessError(
          'PAYMENT_GATEWAY_NOT_CONFIGURED',
          'School Flutterwave connector incomplete',
        );
      }
      const row = await schoolClient.query<{ flutterwave_platform_fee_kobo: string | null }>(
        `SELECT flutterwave_platform_fee_kobo FROM school_payment_setup WHERE id = 1`,
      );
      const feeRaw = row.rows[0]?.flutterwave_platform_fee_kobo;
      schoolSplit = {
        subaccountId: connector.flutterwaveSubaccountId,
        platformFeeKobo: feeRaw ? Number(feeRaw) : null,
      };
    }
    const checkout = await createFlutterwaveCheckoutRow(controlPool, {
      tenantId: input.tenantId,
      kind: input.kind as FlutterwaveCheckoutKind,
      amountKobo: input.amountKobo,
      email: input.email,
      schoolInvoiceId: input.schoolInvoiceId ?? null,
      schoolStudentId: input.schoolStudentId ?? null,
      schoolPinSaleId: input.schoolPinSaleId ?? null,
      saasSubscriptionId: input.saasSubscriptionId ?? null,
      initiatedBySchoolAccountId: input.initiatedBySchoolAccountId ?? null,
      initiatedByPlatformAccountId: input.initiatedByPlatformAccountId ?? null,
    });
    const body = buildFlutterwavePaymentBody({
      amountKobo: input.amountKobo,
      email: input.email,
      reference: checkout.reference,
      redirectUrl: input.successUrl,
      schoolSplit,
    });
    const init = await flutterwaveHttpCreatePayment(def, body);
    const marked = await markFlutterwaveCheckoutInitialized(controlPool, checkout.id, init.checkoutUrl);
    return withAuthorizationUrl(marked);
  }

  if (def.provider === 'stripe') {
    if (def.status !== 'ready' || !def.apiSecret) {
      throw new TenantAccessError('STRIPE_NOT_CONFIGURED', 'Stripe gateway is not ready');
    }
    let schoolSplit: StripeSchoolSplit | null = null;
    if (schoolClient && input.kind !== 'saas_subscription') {
      const connector = await readSchoolGatewayConnector(schoolClient);
      if (!connector.acceptOnlinePayments || !connector.stripeConnectedAccountId) {
        throw new TenantAccessError(
          'PAYMENT_GATEWAY_NOT_CONFIGURED',
          'School Stripe connector incomplete',
        );
      }
      const row = await schoolClient.query<{ stripe_platform_fee_kobo: string | null }>(
        `SELECT stripe_platform_fee_kobo FROM school_payment_setup WHERE id = 1`,
      );
      const feeRaw = row.rows[0]?.stripe_platform_fee_kobo;
      schoolSplit = {
        connectedAccountId: connector.stripeConnectedAccountId,
        platformFeeKobo: feeRaw ? Number(feeRaw) : null,
      };
    }
    const checkout = await createStripeCheckoutRow(controlPool, {
      tenantId: input.tenantId,
      kind: input.kind as StripeCheckoutKind,
      amountKobo: input.amountKobo,
      email: input.email,
      schoolInvoiceId: input.schoolInvoiceId ?? null,
      schoolStudentId: input.schoolStudentId ?? null,
      schoolPinSaleId: input.schoolPinSaleId ?? null,
      saasSubscriptionId: input.saasSubscriptionId ?? null,
      initiatedBySchoolAccountId: input.initiatedBySchoolAccountId ?? null,
      initiatedByPlatformAccountId: input.initiatedByPlatformAccountId ?? null,
    });
    const form = buildStripeCheckoutSessionForm({
      amountKobo: input.amountKobo,
      email: input.email,
      reference: checkout.reference,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      schoolSplit,
    });
    const init = await stripeHttpCreateCheckoutSession(def, form);
    const marked = await markStripeCheckoutInitialized(controlPool, checkout.id, {
      checkoutUrl: init.checkoutUrl,
      stripeSessionId: init.sessionId,
    });
    return withAuthorizationUrl(marked);
  }

  if (def.provider === 'nomba') {
    if (def.status !== 'ready' || !def.apiSecret) {
      throw new TenantAccessError('NOMBA_NOT_CONFIGURED', 'Nomba gateway is not ready');
    }
    let schoolSplit: NombaSchoolSplit | null = null;
    if (schoolClient && input.kind !== 'saas_subscription') {
      const connector = await readSchoolGatewayConnector(schoolClient);
      if (!connector.acceptOnlinePayments || !connector.nombaSubaccountId) {
        throw new TenantAccessError(
          'PAYMENT_GATEWAY_NOT_CONFIGURED',
          'School Nomba connector incomplete',
        );
      }
      const row = await schoolClient.query<{ nomba_platform_fee_kobo: string | null }>(
        `SELECT nomba_platform_fee_kobo FROM school_payment_setup WHERE id = 1`,
      );
      const feeRaw = row.rows[0]?.nomba_platform_fee_kobo;
      schoolSplit = {
        subaccountId: connector.nombaSubaccountId,
        platformFeeKobo: feeRaw ? Number(feeRaw) : null,
      };
    }
    const checkout = await createNombaCheckoutRow(controlPool, {
      tenantId: input.tenantId,
      kind: input.kind as NombaCheckoutKind,
      amountKobo: input.amountKobo,
      email: input.email,
      schoolInvoiceId: input.schoolInvoiceId ?? null,
      schoolStudentId: input.schoolStudentId ?? null,
      schoolPinSaleId: input.schoolPinSaleId ?? null,
      saasSubscriptionId: input.saasSubscriptionId ?? null,
      initiatedBySchoolAccountId: input.initiatedBySchoolAccountId ?? null,
      initiatedByPlatformAccountId: input.initiatedByPlatformAccountId ?? null,
    });
    const body = buildNombaCheckoutOrderBody({
      amountKobo: input.amountKobo,
      email: input.email,
      reference: checkout.reference,
      callbackUrl: input.successUrl,
      schoolSplit,
    });
    const init = await nombaHttpCreateCheckoutOrder(def, body);
    const marked = await markNombaCheckoutInitialized(controlPool, checkout.id, {
      checkoutUrl: init.checkoutUrl,
      nombaOrderId: init.nombaOrderId,
    });
    return withAuthorizationUrl(marked);
  }

  if (def.provider !== 'bachs' || def.status !== 'ready' || !def.apiSecret) {
    throw new TenantAccessError('BACHS_NOT_CONFIGURED', 'Bachs gateway is not ready');
  }

  let schoolSplit: BachsSchoolSplit | null = null;
  if (schoolClient && input.kind !== 'saas_subscription') {
    const connector = await readSchoolGatewayConnector(schoolClient);
    if (!connector.acceptOnlinePayments || !connector.bachsDestinationAccountId) {
      throw new TenantAccessError('PAYMENT_GATEWAY_NOT_CONFIGURED', 'School Bachs connector incomplete');
    }
    const row = await schoolClient.query<{
      bachs_split_mode: string | null;
      bachs_transfer_amount_kobo: string | null;
      bachs_platform_fee_kobo: string | null;
    }>(
      `SELECT bachs_split_mode, bachs_transfer_amount_kobo, bachs_platform_fee_kobo
       FROM school_payment_setup WHERE id = 1`,
    );
    const sr = row.rows[0];
    schoolSplit = {
      destinationAccountId: connector.bachsDestinationAccountId,
      splitMode:
        sr?.bachs_split_mode === 'platform_fee' || sr?.bachs_split_mode === 'transfer_amount'
          ? sr.bachs_split_mode
          : null,
      transferAmountKobo: sr?.bachs_transfer_amount_kobo ? Number(sr.bachs_transfer_amount_kobo) : null,
      platformFeeKobo: sr?.bachs_platform_fee_kobo ? Number(sr.bachs_platform_fee_kobo) : null,
    };
  }

  const checkout = await createBachsCheckoutRow(controlPool, {
    tenantId: input.tenantId,
    kind: input.kind as BachsCheckoutKind,
    amountKobo: input.amountKobo,
    email: input.email,
    schoolInvoiceId: input.schoolInvoiceId ?? null,
    schoolStudentId: input.schoolStudentId ?? null,
    schoolPinSaleId: input.schoolPinSaleId ?? null,
    saasSubscriptionId: input.saasSubscriptionId ?? null,
    initiatedBySchoolAccountId: input.initiatedBySchoolAccountId ?? null,
    initiatedByPlatformAccountId: input.initiatedByPlatformAccountId ?? null,
  });

  const body = buildBachsCheckoutBody({
    amountKobo: input.amountKobo,
    email: input.email,
    reference: checkout.reference,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
    schoolSplit,
  });

  const init = await bachsHttpCreateCheckout(def, body);
  const marked = await markBachsCheckoutInitialized(controlPool, checkout.id, {
    checkoutUrl: init.checkoutUrl,
    bachsCheckoutId: init.checkoutId,
  });
  return withAuthorizationUrl(marked);
}

export async function applyBachsWebhook(
  controlPool: Pool,
  connections: TenantConnectionManager,
  registry: TenantRegistry,
  input: { rawBody: string; signatureV2?: string; timestamp?: string },
): Promise<{ outcome: string }> {
  const def = await getDefaultPlatformPaymentGateway(controlPool);
  if (!def || def.provider !== 'bachs' || !def.webhookSecret) {
    throw new TenantAccessError('BACHS_NOT_CONFIGURED', 'Bachs webhook secret not configured');
  }
  const parsed = parseBachsSignatureV2(input.signatureV2);
  const timestamp = parsed?.t ?? input.timestamp ?? '';
  const sig = parsed?.v1 ?? '';
  if (!timestamp || !sig || !verifyBachsWebhookSignature({
    rawBody: input.rawBody,
    timestamp,
    signatureHex: sig,
    secret: def.webhookSecret,
  })) {
    throw new TenantAccessError('BACHS_SIGNATURE_INVALID', 'Invalid Bachs webhook signature');
  }

  const payload = JSON.parse(input.rawBody) as {
    id?: string;
    type?: string;
    data?: { checkout_id?: string; reference?: string; amount?: string; status?: string };
  };
  const eventId = String(payload.id ?? '');
  const eventType = String(payload.type ?? '');
  if (!eventId) {
    throw new TenantAccessError('BACHS_EVENT_INVALID', 'Missing event id');
  }

  const webhookCheckoutId = payload.data?.checkout_id
    ? String(payload.data.checkout_id)
    : null;

  const dupCheck = await controlPool.query(
    `SELECT 1 FROM platform_bachs_events WHERE event_id = $1 LIMIT 1`,
    [eventId],
  );
  if (dupCheck.rows.length > 0) {
    return { outcome: 'duplicate' };
  }

  if (eventType !== 'collection.succeeded' && eventType !== 'checkout.completed') {
    await recordBachsEvent(controlPool, {
      eventId: `${eventId}_ign`,
      eventType,
      reference: payload.data?.reference ? String(payload.data.reference) : null,
      checkoutId: null,
      outcome: 'ignored',
    });
    return { outcome: 'ignored' };
  }

  let bachsCheckoutId = webhookCheckoutId;
  if (!bachsCheckoutId && payload.data?.reference) {
    const probe = await getBachsCheckoutByReference(controlPool, String(payload.data.reference));
    bachsCheckoutId = probe?.bachsCheckoutId ?? null;
  }
  if (!bachsCheckoutId) {
    throw new TenantAccessError('BACHS_EVENT_INVALID', 'Missing Bachs checkout_id');
  }

  const retrieved = await bachsHttpRetrieveCheckoutSession(def, bachsCheckoutId);
  if (!retrieved.paymentSucceeded) {
    throw new TenantAccessError('BACHS_VERIFY_FAILED', 'Bachs checkout not paid on retrieve');
  }

  let reference = retrieved.reference;
  if (!reference) {
    const byBachsId = await getBachsCheckoutByBachsId(controlPool, bachsCheckoutId);
    reference = byBachsId?.reference ?? null;
  }
  if (!reference) {
    throw new TenantAccessError('BACHS_EVENT_INVALID', 'Missing checkout reference from Bachs retrieve');
  }

  const checkout = await getBachsCheckoutByReference(controlPool, reference);
  if (!checkout) {
    throw new TenantAccessError('BACHS_CHECKOUT_NOT_FOUND', 'Unknown checkout reference');
  }
  if (checkout.bachsCheckoutId && checkout.bachsCheckoutId !== bachsCheckoutId) {
    throw new TenantAccessError('BACHS_REFERENCE_MISMATCH', 'Bachs checkout_id does not match stored session');
  }
  if (retrieved.amountKobo != null && retrieved.amountKobo !== checkout.amountKobo) {
    throw new TenantAccessError('BACHS_AMOUNT_MISMATCH', 'Bachs retrieve amount mismatch');
  }
  if (payload.data?.reference && String(payload.data.reference) !== checkout.reference) {
    throw new TenantAccessError('BACHS_REFERENCE_MISMATCH', 'Webhook reference mismatch');
  }
  if (payload.data?.amount) {
    const kobo = parseBachsAmountToKobo(payload.data.amount);
    if (kobo !== checkout.amountKobo) {
      throw new TenantAccessError('BACHS_AMOUNT_MISMATCH', 'Webhook amount mismatch');
    }
  }
  if (retrieved.currency && retrieved.currency.toUpperCase() !== 'NGN') {
    throw new TenantAccessError('BACHS_CURRENCY_INVALID', 'Only NGN supported');
  }

  if (checkout.status === 'paid') {
    return { outcome: 'duplicate' };
  }

  await markBachsCheckoutPaid(controlPool, checkout.reference);

  if (checkout.kind === 'saas_subscription' && checkout.saasSubscriptionId) {
    await markSaasSubscriptionPaidPaystack(controlPool, {
      actorId: checkout.initiatedByPlatformAccountId,
      subscriptionId: checkout.saasSubscriptionId,
    });
  } else {
    const tenant = await registry.getById(checkout.tenantId);
    if (!tenant) {
      throw new TenantAccessError('TENANT_NOT_FOUND', 'Checkout tenant not found');
    }
    await connections.withTenantClient(tenant, async (client) => {
      await applyBachsSchoolSettlement(client, checkout);
    });
  }

  await recordBachsEvent(controlPool, {
    eventId: `${eventId}_ok`,
    eventType,
    reference: checkout.reference,
    checkoutId: checkout.id,
    outcome: 'applied',
  });
  return { outcome: 'applied' };
}

export async function applyFlutterwaveWebhook(
  controlPool: Pool,
  connections: TenantConnectionManager,
  registry: TenantRegistry,
  input: { rawBody: string; verifHash?: string },
): Promise<{ outcome: string }> {
  const def = await getDefaultPlatformPaymentGateway(controlPool);
  if (!def || def.provider !== 'flutterwave' || !def.webhookSecret) {
    throw new TenantAccessError(
      'FLUTTERWAVE_NOT_CONFIGURED',
      'Flutterwave webhook secret hash not configured',
    );
  }
  if (!verifyFlutterwaveVerifHash(input.verifHash, def.webhookSecret)) {
    throw new TenantAccessError('FLUTTERWAVE_SIGNATURE_INVALID', 'Invalid Flutterwave verif-hash');
  }

  const payload = JSON.parse(input.rawBody) as {
    event?: string;
    data?: {
      id?: number | string;
      tx_ref?: string;
      amount?: number | string;
      currency?: string;
      status?: string;
    };
  };
  const eventType = String(payload.event ?? '');
  const data = payload.data;
  const txRef = data?.tx_ref ? String(data.tx_ref) : '';
  if (!txRef) {
    throw new TenantAccessError('FLUTTERWAVE_EVENT_INVALID', 'Missing tx_ref');
  }

  const eventId = flutterwaveEventDedupeId(eventType, txRef, data?.id);
  const dupCheck = await controlPool.query(
    `SELECT 1 FROM platform_flutterwave_events WHERE event_id = $1 OR event_id = $2 LIMIT 1`,
    [eventId, `${eventId}_ok`],
  );
  if (dupCheck.rows.length > 0) {
    return { outcome: 'duplicate' };
  }

  if (eventType !== 'charge.completed') {
    await recordFlutterwaveEvent(controlPool, {
      eventId: `${eventId}_ign`,
      eventType,
      reference: txRef,
      checkoutId: null,
      outcome: 'ignored',
    });
    return { outcome: 'ignored' };
  }

  if (data?.status !== 'successful') {
    await recordFlutterwaveEvent(controlPool, {
      eventId: `${eventId}_bad`,
      eventType,
      reference: txRef,
      checkoutId: null,
      outcome: 'rejected',
    });
    return { outcome: 'ignored' };
  }
  if (data?.currency && String(data.currency).toUpperCase() !== 'NGN') {
    throw new TenantAccessError('FLUTTERWAVE_CURRENCY_INVALID', 'Only NGN supported');
  }

  const checkout = await getFlutterwaveCheckoutByReference(controlPool, txRef);
  if (!checkout) {
    throw new TenantAccessError('FLUTTERWAVE_CHECKOUT_NOT_FOUND', 'Unknown checkout reference');
  }
  if (data?.amount != null) {
    const kobo = parseFlutterwaveAmountToKobo(data.amount);
    if (kobo !== checkout.amountKobo) {
      throw new TenantAccessError('FLUTTERWAVE_AMOUNT_MISMATCH', 'Webhook amount mismatch');
    }
  }
  if (data?.id == null) {
    throw new TenantAccessError('FLUTTERWAVE_EVENT_INVALID', 'Missing Flutterwave transaction id');
  }
  const verified = await flutterwaveHttpVerifyTransaction(def, data.id);
  if (verified.status !== 'successful') {
    throw new TenantAccessError('FLUTTERWAVE_VERIFY_FAILED', 'Flutterwave verify status mismatch');
  }
  if (verified.amountKobo != null && verified.amountKobo !== checkout.amountKobo) {
    throw new TenantAccessError('FLUTTERWAVE_AMOUNT_MISMATCH', 'Flutterwave verify amount mismatch');
  }
  if (verified.txRef && verified.txRef !== checkout.reference) {
    throw new TenantAccessError('FLUTTERWAVE_REFERENCE_MISMATCH', 'Flutterwave verify tx_ref mismatch');
  }

  if (checkout.status === 'paid') {
    return { outcome: 'duplicate' };
  }

  const flwId = data?.id != null ? Number(data.id) : null;
  await markFlutterwaveCheckoutPaid(controlPool, checkout.reference, flwId);

  if (checkout.kind === 'saas_subscription' && checkout.saasSubscriptionId) {
    await markSaasSubscriptionPaidPaystack(controlPool, {
      actorId: checkout.initiatedByPlatformAccountId,
      subscriptionId: checkout.saasSubscriptionId,
    });
  } else if (checkout.kind !== 'saas_subscription') {
    const tenant = await registry.getById(checkout.tenantId);
    if (!tenant) {
      throw new TenantAccessError('TENANT_NOT_FOUND', 'Checkout tenant not found');
    }
    await connections.withTenantClient(tenant, async (client) => {
      await applyFlutterwaveSchoolSettlement(client, checkout);
    });
  }

  await recordFlutterwaveEvent(controlPool, {
    eventId: `${eventId}_ok`,
    eventType,
    reference: checkout.reference,
    checkoutId: checkout.id,
    outcome: 'applied',
  });
  return { outcome: 'applied' };
}

export async function applyStripeWebhook(
  controlPool: Pool,
  connections: TenantConnectionManager,
  registry: TenantRegistry,
  input: { rawBody: string; signatureHeader?: string },
): Promise<{ outcome: string }> {
  const def = await getDefaultPlatformPaymentGateway(controlPool);
  if (!def || def.provider !== 'stripe' || !def.webhookSecret) {
    throw new TenantAccessError('STRIPE_NOT_CONFIGURED', 'Stripe webhook secret not configured');
  }
  if (
    !verifyStripeWebhookSignature({
      rawBody: input.rawBody,
      signatureHeader: input.signatureHeader,
      secret: def.webhookSecret,
    })
  ) {
    throw new TenantAccessError('STRIPE_SIGNATURE_INVALID', 'Invalid Stripe webhook signature');
  }
  const payload = JSON.parse(input.rawBody) as {
    id?: string;
    type?: string;
    data?: {
      object?: {
        id?: string;
        client_reference_id?: string;
        metadata?: { myskolos_reference?: string };
        amount_total?: number;
      };
    };
  };
  const eventId = String(payload.id ?? '');
  const eventType = String(payload.type ?? '');
  if (!eventId) {
    throw new TenantAccessError('STRIPE_EVENT_INVALID', 'Missing event id');
  }
  const dupCheck = await controlPool.query(
    `SELECT 1 FROM platform_stripe_events WHERE event_id = $1 OR event_id = $2 LIMIT 1`,
    [eventId, `${eventId}_ok`],
  );
  if (dupCheck.rows.length > 0) {
    return { outcome: 'duplicate' };
  }
  if (eventType !== 'checkout.session.completed') {
    await recordStripeEvent(controlPool, {
      eventId: `${eventId}_ign`,
      eventType,
      reference: null,
      checkoutId: null,
      outcome: 'ignored',
    });
    return { outcome: 'ignored' };
  }
  const session = payload.data?.object;
  const sessionId = session?.id ? String(session.id) : '';
  if (!sessionId) {
    throw new TenantAccessError('STRIPE_EVENT_INVALID', 'Missing checkout session id');
  }
  const retrieved = await stripeHttpRetrieveCheckoutSession(def, sessionId);
  if (!retrieved.paid) {
    throw new TenantAccessError('STRIPE_VERIFY_FAILED', 'Stripe session not paid');
  }
  const reference = retrieved.reference;
  if (!reference) {
    throw new TenantAccessError('STRIPE_EVENT_INVALID', 'Missing checkout reference from Stripe verify');
  }
  if (retrieved.amountTotal != null) {
    const checkoutProbe = await getStripeCheckoutByReference(controlPool, reference);
    if (checkoutProbe && retrieved.amountTotal !== checkoutProbe.amountKobo) {
      throw new TenantAccessError('STRIPE_AMOUNT_MISMATCH', 'Stripe verify amount mismatch');
    }
  }
  const checkout = await getStripeCheckoutByReference(controlPool, reference);
  if (!checkout) {
    throw new TenantAccessError('STRIPE_CHECKOUT_NOT_FOUND', 'Unknown checkout reference');
  }
  if (checkout.status === 'paid') {
    return { outcome: 'duplicate' };
  }
  await markStripeCheckoutPaid(controlPool, checkout.reference);
  if (checkout.kind === 'saas_subscription' && checkout.saasSubscriptionId) {
    await markSaasFromStripeCheckout(controlPool, checkout);
  } else if (checkout.kind !== 'saas_subscription') {
    const tenant = await registry.getById(checkout.tenantId);
    if (!tenant) {
      throw new TenantAccessError('TENANT_NOT_FOUND', 'Checkout tenant not found');
    }
    await connections.withTenantClient(tenant, async (client) => {
      await applyStripeSchoolSettlement(client, checkout);
    });
  }
  await recordStripeEvent(controlPool, {
    eventId: `${eventId}_ok`,
    eventType,
    reference: checkout.reference,
    checkoutId: checkout.id,
    outcome: 'applied',
  });
  return { outcome: 'applied' };
}

export async function applyNombaWebhook(
  controlPool: Pool,
  connections: TenantConnectionManager,
  registry: TenantRegistry,
  input: {
    rawBody: string;
    nombaSignature?: string;
    nombaTimestamp?: string;
  },
): Promise<{ outcome: string }> {
  const def = await getDefaultPlatformPaymentGateway(controlPool);
  if (!def || def.provider !== 'nomba' || !def.webhookSecret) {
    throw new TenantAccessError('NOMBA_NOT_CONFIGURED', 'Nomba webhook signature key not configured');
  }
  const payload = JSON.parse(input.rawBody) as NombaWebhookPayload;
  if (
    !verifyNombaWebhookSignature({
      payload,
      rawBody: input.rawBody,
      secret: def.webhookSecret,
      nombaTimestamp: input.nombaTimestamp,
      signatureHeader: input.nombaSignature,
    })
  ) {
    throw new TenantAccessError('NOMBA_SIGNATURE_INVALID', 'Invalid Nomba webhook signature');
  }
  const eventType = String(payload.event_type ?? '');
  const requestId = String(payload.requestId ?? '');
  if (!requestId) {
    throw new TenantAccessError('NOMBA_EVENT_INVALID', 'Missing requestId');
  }
  const dupCheck = await controlPool.query(
    `SELECT 1 FROM platform_nomba_events WHERE event_id = $1 OR event_id = $2 LIMIT 1`,
    [requestId, `${requestId}_ok`],
  );
  if (dupCheck.rows.length > 0) {
    return { outcome: 'duplicate' };
  }
  if (eventType !== 'payment_success') {
    await recordNombaEvent(controlPool, {
      eventId: `${requestId}_ign`,
      eventType,
      reference: null,
      checkoutId: null,
      outcome: 'ignored',
    });
    return { outcome: 'ignored' };
  }
  const txId = payload.data?.transaction?.transactionId;
  if (!txId) {
    throw new TenantAccessError('NOMBA_EVENT_INVALID', 'Missing transactionId for payment_success');
  }
  const verified = await nombaHttpVerifyTransaction(def, String(txId));
  if (verified.status !== 'SUCCESS') {
    throw new TenantAccessError('NOMBA_VERIFY_FAILED', 'Nomba verify status not SUCCESS');
  }
  const reference = verified.orderReference;
  if (!reference) {
    throw new TenantAccessError('NOMBA_EVENT_INVALID', 'Missing order reference from Nomba verify');
  }
  if (verified.amountKobo != null) {
    const probe = await getNombaCheckoutByReference(controlPool, reference);
    if (probe && verified.amountKobo !== probe.amountKobo) {
      throw new TenantAccessError('NOMBA_AMOUNT_MISMATCH', 'Nomba verify amount mismatch');
    }
  }
  const checkout = await getNombaCheckoutByReference(controlPool, reference);
  if (!checkout) {
    throw new TenantAccessError('NOMBA_CHECKOUT_NOT_FOUND', 'Unknown checkout reference');
  }
  if (payload.data?.transaction?.transactionAmount != null) {
    const kobo = Math.round(Number(payload.data.transaction.transactionAmount) * 100);
    if (kobo !== checkout.amountKobo) {
      throw new TenantAccessError('NOMBA_AMOUNT_MISMATCH', 'Webhook amount mismatch');
    }
  }
  if (checkout.status === 'paid') {
    return { outcome: 'duplicate' };
  }
  await markNombaCheckoutPaid(controlPool, checkout.reference);
  if (checkout.kind === 'saas_subscription' && checkout.saasSubscriptionId) {
    await markSaasFromNombaCheckout(controlPool, checkout);
  } else if (checkout.kind !== 'saas_subscription') {
    const tenant = await registry.getById(checkout.tenantId);
    if (!tenant) {
      throw new TenantAccessError('TENANT_NOT_FOUND', 'Checkout tenant not found');
    }
    await connections.withTenantClient(tenant, async (client) => {
      await applyNombaSchoolSettlement(client, checkout);
    });
  }
  await recordNombaEvent(controlPool, {
    eventId: `${requestId}_ok`,
    eventType,
    reference: checkout.reference,
    checkoutId: checkout.id,
    outcome: 'applied',
  });
  return { outcome: 'applied' };
}