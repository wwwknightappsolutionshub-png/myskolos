/**
 * Stripe Checkout Sessions + webhooks (docs.stripe.com, 2026-12-17). NGN Connect destination charges.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { recordGatewayConfirmedPayment } from './fees.js';
import { issueResultPinSale } from './grade-logbook.js';
import { markSaasSubscriptionPaidPaystack } from './paystack.js';
import type { PlatformPaymentGatewayInternal } from './platform-payment-gateways.js';

export const STRIPE_API_BASE = 'https://api.stripe.com/v1';

export const STRIPE_CHECKOUT_KINDS = ['school_fee', 'pin_sale', 'saas_subscription'] as const;
export type StripeCheckoutKind = (typeof STRIPE_CHECKOUT_KINDS)[number];

export type StripeCheckout = {
  id: string;
  tenantId: string;
  kind: StripeCheckoutKind;
  reference: string;
  stripeSessionId: string | null;
  amountKobo: number;
  currency: string;
  status: 'pending' | 'initialized' | 'paid' | 'failed';
  email: string | null;
  schoolInvoiceId: string | null;
  schoolStudentId: string | null;
  schoolPinSaleId: string | null;
  saasSubscriptionId: string | null;
  initiatedBySchoolAccountId: string | null;
  initiatedByPlatformAccountId: string | null;
  checkoutUrl: string | null;
  paidAt: string | null;
  createdAt: string;
};

export type StripeSchoolSplit = {
  connectedAccountId: string;
  platformFeeKobo: number | null;
};

function mapCheckout(row: Record<string, unknown>): StripeCheckout {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    kind: row.kind as StripeCheckoutKind,
    reference: String(row.reference),
    stripeSessionId: row.stripe_session_id == null ? null : String(row.stripe_session_id),
    amountKobo: Number(row.amount_kobo),
    currency: String(row.currency),
    status: row.status as StripeCheckout['status'],
    email: row.email == null ? null : String(row.email),
    schoolInvoiceId: row.school_invoice_id == null ? null : String(row.school_invoice_id),
    schoolStudentId: row.school_student_id == null ? null : String(row.school_student_id),
    schoolPinSaleId: row.school_pin_sale_id == null ? null : String(row.school_pin_sale_id),
    saasSubscriptionId:
      row.saas_subscription_id == null ? null : String(row.saas_subscription_id),
    initiatedBySchoolAccountId:
      row.initiated_by_school_account_id == null
        ? null
        : String(row.initiated_by_school_account_id),
    initiatedByPlatformAccountId:
      row.initiated_by_platform_account_id == null
        ? null
        : String(row.initiated_by_platform_account_id),
    checkoutUrl: row.checkout_url == null ? null : String(row.checkout_url),
    paidAt: row.paid_at ? new Date(String(row.paid_at)).toISOString() : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export function isStripeFixtureApiKey(apiSecret: string | null): boolean {
  return apiSecret === 'test_fixture' || (apiSecret?.startsWith('test_fixture:') ?? false);
}

export function parseStripeSignatureHeader(header: string | undefined): { t: string; v1: string } | null {
  if (!header) return null;
  let t = '';
  let v1 = '';
  for (const part of header.split(',')) {
    const [k, v] = part.split('=');
    if (k?.trim() === 't') t = v ?? '';
    if (k?.trim() === 'v1') v1 = v ?? '';
  }
  if (!t || !v1) return null;
  return { t, v1 };
}

export function verifyStripeWebhookSignature(input: {
  rawBody: string;
  signatureHeader: string | undefined;
  secret: string;
}): boolean {
  const parsed = parseStripeSignatureHeader(input.signatureHeader);
  if (!parsed) return false;
  const signed = `${parsed.t}.${input.rawBody}`;
  const expected = createHmac('sha256', input.secret).update(signed, 'utf8').digest('hex');
  try {
    const a = Buffer.from(parsed.v1, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function encodeForm(fields: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    params.append(k, String(v));
  }
  return params.toString();
}

export function buildStripeCheckoutSessionForm(input: {
  amountKobo: number;
  email: string;
  reference: string;
  successUrl: string;
  cancelUrl: string;
  schoolSplit: StripeSchoolSplit | null;
}): Record<string, string | number> {
  const fields: Record<string, string | number> = {
    mode: 'payment',
    'line_items[0][quantity]': 1,
    'line_items[0][price_data][currency]': 'ngn',
    'line_items[0][price_data][unit_amount]': input.amountKobo,
    'line_items[0][price_data][product_data][name]': 'MySkolOS school fees',
    customer_email: input.email,
    client_reference_id: input.reference.slice(0, 200),
    'metadata[myskolos_reference]': input.reference,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
  };
  if (input.schoolSplit?.connectedAccountId) {
    fields['payment_intent_data[transfer_data][destination]'] = input.schoolSplit.connectedAccountId;
    if (input.schoolSplit.platformFeeKobo != null && input.schoolSplit.platformFeeKobo > 0) {
      fields['payment_intent_data[application_fee_amount]'] = input.schoolSplit.platformFeeKobo;
    }
  }
  return fields;
}

export async function createStripeCheckoutRow(
  pool: Pool,
  input: {
    tenantId: string;
    kind: StripeCheckoutKind;
    amountKobo: number;
    email: string;
    schoolInvoiceId?: string | null;
    schoolStudentId?: string | null;
    schoolPinSaleId?: string | null;
    saasSubscriptionId?: string | null;
    initiatedBySchoolAccountId?: string | null;
    initiatedByPlatformAccountId?: string | null;
  },
): Promise<StripeCheckout> {
  const id = newId();
  const reference = `str_${id.replace(/-/g, '').slice(0, 20)}`;
  const result = await pool.query(
    `INSERT INTO platform_stripe_checkouts (
       id, tenant_id, kind, reference, amount_kobo, email,
       school_invoice_id, school_student_id, school_pin_sale_id, saas_subscription_id,
       initiated_by_school_account_id, initiated_by_platform_account_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING *`,
    [
      id,
      input.tenantId,
      input.kind,
      reference,
      input.amountKobo,
      input.email,
      input.schoolInvoiceId ?? null,
      input.schoolStudentId ?? null,
      input.schoolPinSaleId ?? null,
      input.saasSubscriptionId ?? null,
      input.initiatedBySchoolAccountId ?? null,
      input.initiatedByPlatformAccountId ?? null,
    ],
  );
  return mapCheckout(result.rows[0] as Record<string, unknown>);
}

export async function getStripeCheckoutByReference(
  pool: Pool,
  reference: string,
): Promise<StripeCheckout | null> {
  const result = await pool.query(`SELECT * FROM platform_stripe_checkouts WHERE reference = $1`, [
    reference,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapCheckout(row) : null;
}

export async function markStripeCheckoutInitialized(
  pool: Pool,
  id: string,
  input: { checkoutUrl: string; stripeSessionId: string },
): Promise<StripeCheckout> {
  const result = await pool.query(
    `UPDATE platform_stripe_checkouts
     SET status = 'initialized', checkout_url = $2, stripe_session_id = $3, updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [id, input.checkoutUrl, input.stripeSessionId],
  );
  if (!result.rows[0]) {
    throw new TenantAccessError('STRIPE_CHECKOUT_NOT_FOUND', 'checkout not found');
  }
  return mapCheckout(result.rows[0] as Record<string, unknown>);
}

export async function markStripeCheckoutPaid(pool: Pool, reference: string): Promise<StripeCheckout> {
  const result = await pool.query(
    `UPDATE platform_stripe_checkouts
     SET status = 'paid', paid_at = now(), updated_at = now()
     WHERE reference = $1 AND status <> 'paid'
     RETURNING *`,
    [reference],
  );
  if (!result.rows[0]) {
    throw new TenantAccessError('STRIPE_CHECKOUT_NOT_FOUND', 'checkout not found');
  }
  return mapCheckout(result.rows[0] as Record<string, unknown>);
}

export async function recordStripeEvent(
  pool: Pool,
  input: {
    eventId: string;
    eventType: string;
    reference: string | null;
    checkoutId: string | null;
    outcome: 'applied' | 'duplicate' | 'ignored' | 'rejected';
  },
): Promise<'inserted' | 'duplicate'> {
  try {
    await pool.query(
      `INSERT INTO platform_stripe_events (id, event_id, reference, event_type, checkout_id, outcome)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [newId(), input.eventId, input.reference, input.eventType, input.checkoutId, input.outcome],
    );
    return 'inserted';
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '23505') return 'duplicate';
    throw err;
  }
}

export async function stripeHttpCreateCheckoutSession(
  gateway: PlatformPaymentGatewayInternal,
  formFields: Record<string, string | number>,
): Promise<{ checkoutUrl: string; sessionId: string }> {
  if (!gateway.apiSecret) {
    throw new TenantAccessError('STRIPE_NOT_CONFIGURED', 'Stripe API secret is not configured');
  }
  if (isStripeFixtureApiKey(gateway.apiSecret)) {
    const ref = String(formFields['metadata[myskolos_reference]'] ?? 'fixture');
    return {
      sessionId: `cs_fixture_${ref.slice(0, 10)}`,
      checkoutUrl: `https://checkout.stripe.com/c/pay/fixture_${ref.slice(0, 8)}`,
    };
  }
  const res = await fetch(`${STRIPE_API_BASE}/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gateway.apiSecret}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: encodeForm(formFields),
  });
  const json = (await res.json().catch(() => ({}))) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.id || !json.url) {
    throw new TenantAccessError(
      'STRIPE_INITIALIZE_FAILED',
      json.error?.message || 'Stripe Checkout Session create failed',
    );
  }
  return { sessionId: json.id, checkoutUrl: json.url };
}

export async function stripeHttpRetrieveCheckoutSession(
  gateway: PlatformPaymentGatewayInternal,
  sessionId: string,
): Promise<{ paid: boolean; amountTotal: number | null; currency: string | null; reference: string | null }> {
  if (isStripeFixtureApiKey(gateway.apiSecret)) {
    return { paid: true, amountTotal: null, currency: 'ngn', reference: null };
  }
  if (!gateway.apiSecret) {
    throw new TenantAccessError('STRIPE_NOT_CONFIGURED', 'Stripe API secret is not configured');
  }
  const res = await fetch(`${STRIPE_API_BASE}/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    headers: { Authorization: `Bearer ${gateway.apiSecret}` },
  });
  const json = (await res.json().catch(() => ({}))) as {
    payment_status?: string;
    amount_total?: number;
    currency?: string;
    client_reference_id?: string;
    metadata?: { myskolos_reference?: string };
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new TenantAccessError(
      'STRIPE_VERIFY_FAILED',
      json.error?.message || 'Stripe session retrieve failed',
    );
  }
  const ref =
    json.metadata?.myskolos_reference ??
    (json.client_reference_id ? String(json.client_reference_id) : null);
  return {
    paid: json.payment_status === 'paid',
    amountTotal: json.amount_total ?? null,
    currency: json.currency ?? null,
    reference: ref,
  };
}

export async function testStripeGatewayConnection(
  gateway: PlatformPaymentGatewayInternal,
): Promise<{ ok: boolean; detail: string }> {
  if (!gateway.apiSecret) return { ok: false, detail: 'API secret not configured' };
  if (isStripeFixtureApiKey(gateway.apiSecret)) {
    return { ok: true, detail: 'Fixture key accepted (no HTTP)' };
  }
  const res = await fetch(`${STRIPE_API_BASE}/balance`, {
    headers: { Authorization: `Bearer ${gateway.apiSecret}` },
  });
  if (res.status === 401) return { ok: false, detail: 'Unauthorized — check secret key' };
  if (res.ok) return { ok: true, detail: 'Reachable (balance)' };
  return { ok: false, detail: `Unexpected HTTP ${res.status}` };
}

export async function applyStripeSchoolSettlement(
  client: PoolClient,
  checkout: StripeCheckout,
): Promise<void> {
  let schoolActor: string | null = checkout.initiatedBySchoolAccountId;
  if (!schoolActor) {
    schoolActor =
      (
        await client.query<{ id: string }>(
          `SELECT sa.id FROM school_accounts sa
         JOIN account_roles ar ON ar.account_id = sa.id
         JOIN roles r ON r.id = ar.role_id
         WHERE r.name = 'school_admin' AND sa.status = 'active' LIMIT 1`,
        )
      ).rows[0]?.id ?? null;
  }
  if (!schoolActor) {
    throw new TenantAccessError('STRIPE_SETTLEMENT_NO_ACTOR', 'No school account for settlement');
  }
  const paidOn = new Date().toISOString().slice(0, 10);
  if (checkout.kind === 'school_fee' || checkout.kind === 'pin_sale') {
    if (!checkout.schoolInvoiceId || !checkout.schoolStudentId) {
      throw new TenantAccessError('STRIPE_CHECKOUT_INVALID', 'fee checkout missing invoice');
    }
    await recordGatewayConfirmedPayment(client, schoolActor, {
      studentId: checkout.schoolStudentId,
      amountKobo: checkout.amountKobo,
      paidOn,
      referenceText: checkout.reference,
      idempotencyKey: `str_${checkout.reference}`.slice(0, 80),
      allocations: [{ invoiceId: checkout.schoolInvoiceId, amountKobo: checkout.amountKobo }],
      source: 'stripe_webhook',
    });
    if (checkout.kind === 'pin_sale' && checkout.schoolPinSaleId) {
      await issueResultPinSale(client, schoolActor, checkout.schoolPinSaleId, 'stripe_webhook');
    }
  }
}

export async function markSaasFromStripeCheckout(
  pool: Pool,
  checkout: StripeCheckout,
): Promise<void> {
  if (checkout.kind !== 'saas_subscription' || !checkout.saasSubscriptionId) return;
  await markSaasSubscriptionPaidPaystack(pool, {
    actorId: checkout.initiatedByPlatformAccountId,
    subscriptionId: checkout.saasSubscriptionId,
  });
}