/**
 * Bachs checkout + webhook settlement (docs.bachs.io, 2026-12-17).
 * Sandbox: https://sandbox-api.bachs.io/v1/checkout-sessions
 * Live: https://api.bachs.io/v1/checkout-sessions
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { recordGatewayConfirmedPayment } from './fees.js';
import { issueResultPinSale } from './grade-logbook.js';
import { markSaasSubscriptionPaidPaystack } from './paystack.js';
import {
  getDefaultPlatformPaymentGateway,
  type PlatformPaymentGatewayInternal,
} from './platform-payment-gateways.js';

export const BACHS_CHECKOUT_KINDS = ['school_fee', 'pin_sale', 'saas_subscription'] as const;
export type BachsCheckoutKind = (typeof BACHS_CHECKOUT_KINDS)[number];

export type BachsCheckout = {
  id: string;
  tenantId: string;
  kind: BachsCheckoutKind;
  reference: string;
  bachsCheckoutId: string | null;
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

function mapCheckout(row: Record<string, unknown>): BachsCheckout {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    kind: row.kind as BachsCheckoutKind,
    reference: String(row.reference),
    bachsCheckoutId: row.bachs_checkout_id == null ? null : String(row.bachs_checkout_id),
    amountKobo: Number(row.amount_kobo),
    currency: String(row.currency),
    status: row.status as BachsCheckout['status'],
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

export function bachsApiBase(mode: 'test' | 'live'): string {
  return mode === 'test' ? 'https://sandbox-api.bachs.io' : 'https://api.bachs.io';
}

export function koboToNgnDecimal(kobo: number): string {
  const major = (kobo / 100).toFixed(2);
  return major;
}

export function parseBachsAmountToKobo(amount: unknown): number {
  const n = Number(String(amount ?? '').replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) {
    throw new TenantAccessError('BACHS_AMOUNT_INVALID', 'Invalid Bachs collection amount');
  }
  return Math.round(n * 100);
}

/** HMAC-SHA256 hex of `{timestamp}.{raw}` per Bachs webhook docs. */
export function verifyBachsWebhookSignature(input: {
  rawBody: string;
  timestamp: string;
  signatureHex: string;
  secret: string;
}): boolean {
  const payload = `${input.timestamp}.${input.rawBody}`;
  const expected = createHmac('sha256', input.secret).update(payload).digest('hex');
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(input.signatureHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function parseBachsSignatureV2(header: string | undefined): { t: string; v1: string } | null {
  if (!header) return null;
  const parts = header.split(',').map((p) => p.trim());
  let t = '';
  let v1 = '';
  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't') t = v ?? '';
    if (k === 'v1') v1 = v ?? '';
  }
  if (!t || !v1) return null;
  return { t, v1 };
}

export function isBachsFixtureApiKey(apiSecret: string | null): boolean {
  return apiSecret === 'test_fixture' || (apiSecret?.startsWith('test_fixture:') ?? false);
}

export async function createBachsCheckoutRow(
  pool: Pool,
  input: {
    tenantId: string;
    kind: BachsCheckoutKind;
    amountKobo: number;
    email: string;
    schoolInvoiceId?: string | null;
    schoolStudentId?: string | null;
    schoolPinSaleId?: string | null;
    saasSubscriptionId?: string | null;
    initiatedBySchoolAccountId?: string | null;
    initiatedByPlatformAccountId?: string | null;
  },
): Promise<BachsCheckout> {
  const id = newId();
  const reference = `bachs_${id.replace(/-/g, '').slice(0, 24)}`;
  const result = await pool.query(
    `INSERT INTO platform_bachs_checkouts (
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

export async function getBachsCheckoutByReference(
  pool: Pool,
  reference: string,
): Promise<BachsCheckout | null> {
  const result = await pool.query(`SELECT * FROM platform_bachs_checkouts WHERE reference = $1`, [
    reference,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapCheckout(row) : null;
}

export async function getBachsCheckoutByBachsId(
  pool: Pool,
  bachsCheckoutId: string,
): Promise<BachsCheckout | null> {
  const result = await pool.query(
    `SELECT * FROM platform_bachs_checkouts WHERE bachs_checkout_id = $1`,
    [bachsCheckoutId],
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapCheckout(row) : null;
}

export type BachsRetrievedCheckoutSession = {
  completed: boolean;
  paymentSucceeded: boolean;
  reference: string | null;
  amountKobo: number | null;
  currency: string | null;
};

/** `GET /v1/checkout-sessions/{checkout_id}` — server-side verify before settlement (docs.bachs.io). */
export function bachsRetrieveIndicatesPaid(input: {
  status: string;
  paymentStatus: string | null;
}): boolean {
  if (input.status !== 'completed') return false;
  if (input.paymentStatus && input.paymentStatus !== 'succeeded') return false;
  return true;
}

export async function bachsHttpRetrieveCheckoutSession(
  gateway: PlatformPaymentGatewayInternal,
  checkoutId: string,
): Promise<BachsRetrievedCheckoutSession> {
  if (isBachsFixtureApiKey(gateway.apiSecret)) {
    return {
      completed: true,
      paymentSucceeded: true,
      reference: null,
      amountKobo: null,
      currency: 'NGN',
    };
  }
  if (!gateway.apiSecret) {
    throw new TenantAccessError('BACHS_NOT_CONFIGURED', 'Bachs API secret is not configured');
  }
  const base = bachsApiBase(gateway.mode);
  const res = await fetch(`${base}/v1/checkout-sessions/${encodeURIComponent(checkoutId)}`, {
    headers: { Authorization: `Bearer ${gateway.apiSecret}` },
  });
  const json = (await res.json().catch(() => ({}))) as {
    checkout_id?: string;
    status?: string;
    amount?: string;
    currency?: string;
    reference?: string | null;
    payment_status?: string | null;
    detail?: string;
    error_code?: string;
  };
  if (!res.ok) {
    throw new TenantAccessError(
      'BACHS_VERIFY_FAILED',
      json.detail || json.error_code || 'Bachs checkout retrieve failed',
    );
  }
  const status = String(json.status ?? '');
  const paymentStatus =
    json.payment_status == null || json.payment_status === ''
      ? null
      : String(json.payment_status);
  const paymentSucceeded = bachsRetrieveIndicatesPaid({ status, paymentStatus });
  const amountKobo = json.amount ? parseBachsAmountToKobo(json.amount) : null;
  return {
    completed: status === 'completed',
    paymentSucceeded,
    reference: json.reference ? String(json.reference) : null,
    amountKobo,
    currency: json.currency ? String(json.currency) : null,
  };
}

export async function markBachsCheckoutInitialized(
  pool: Pool,
  id: string,
  input: { checkoutUrl: string; bachsCheckoutId: string },
): Promise<BachsCheckout> {
  const result = await pool.query(
    `UPDATE platform_bachs_checkouts
     SET status = 'initialized', checkout_url = $2, bachs_checkout_id = $3, updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [id, input.checkoutUrl, input.bachsCheckoutId],
  );
  if (!result.rows[0]) throw new TenantAccessError('BACHS_CHECKOUT_NOT_FOUND', 'checkout not found');
  return mapCheckout(result.rows[0] as Record<string, unknown>);
}

export async function markBachsCheckoutPaid(
  pool: Pool,
  reference: string,
): Promise<BachsCheckout> {
  const result = await pool.query(
    `UPDATE platform_bachs_checkouts
     SET status = 'paid', paid_at = now(), updated_at = now()
     WHERE reference = $1 AND status <> 'paid'
     RETURNING *`,
    [reference],
  );
  if (!result.rows[0]) throw new TenantAccessError('BACHS_CHECKOUT_NOT_FOUND', 'checkout not found');
  return mapCheckout(result.rows[0] as Record<string, unknown>);
}

export async function recordBachsEvent(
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
      `INSERT INTO platform_bachs_events (id, event_id, reference, event_type, checkout_id, outcome)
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

export type BachsSchoolSplit = {
  destinationAccountId: string;
  splitMode: 'platform_fee' | 'transfer_amount' | null;
  transferAmountKobo: number | null;
  platformFeeKobo: number | null;
};

export function buildBachsCheckoutBody(input: {
  amountKobo: number;
  email: string;
  customerName?: string | null;
  reference: string;
  successUrl: string;
  cancelUrl: string;
  schoolSplit: BachsSchoolSplit | null;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    pricing: {
      unit_amount: koboToNgnDecimal(input.amountKobo),
      currency: 'NGN',
    },
    customer: {
      email: input.email,
      ...(input.customerName ? { name: input.customerName } : {}),
    },
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    reference: input.reference,
    payment_method_types: ['NGN_CARD', 'NGN_BANK_TRANSFER'],
  };
  if (input.schoolSplit?.destinationAccountId) {
    const td: Record<string, string> = { account: input.schoolSplit.destinationAccountId };
    body.transfer_data = td;
    if (input.schoolSplit.splitMode === 'transfer_amount' && input.schoolSplit.transferAmountKobo) {
      td.amount = koboToNgnDecimal(input.schoolSplit.transferAmountKobo);
    } else if (input.schoolSplit.splitMode === 'platform_fee' && input.schoolSplit.platformFeeKobo) {
      body.platform_fee = koboToNgnDecimal(input.schoolSplit.platformFeeKobo);
    }
  }
  return body;
}

export async function bachsHttpCreateCheckout(
  gateway: PlatformPaymentGatewayInternal,
  body: Record<string, unknown>,
): Promise<{ checkoutId: string; checkoutUrl: string }> {
  if (!gateway.apiSecret) {
    throw new TenantAccessError('BACHS_NOT_CONFIGURED', 'Bachs API secret is not configured');
  }
  if (isBachsFixtureApiKey(gateway.apiSecret)) {
    const ref = String(body.reference ?? 'fixture');
    return {
      checkoutId: `chk_fixture_${ref.slice(0, 12)}`,
      checkoutUrl: `https://checkout.bachs.io/c/fixture_${ref.slice(0, 8)}`,
    };
  }
  const base = bachsApiBase(gateway.mode);
  const res = await fetch(`${base}/v1/checkout-sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gateway.apiSecret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    checkout_id?: string;
    checkout_url?: string;
    detail?: string;
    error_code?: string;
  };
  if (!res.ok || !json.checkout_id || !json.checkout_url) {
    throw new TenantAccessError(
      'BACHS_INITIALIZE_FAILED',
      json.detail || json.error_code || 'Bachs checkout session failed',
    );
  }
  return { checkoutId: json.checkout_id, checkoutUrl: json.checkout_url };
}

export async function testBachsGatewayConnection(
  gateway: PlatformPaymentGatewayInternal,
): Promise<{ ok: boolean; detail: string }> {
  if (!gateway.apiSecret) {
    return { ok: false, detail: 'API secret not configured' };
  }
  if (isBachsFixtureApiKey(gateway.apiSecret)) {
    return { ok: true, detail: 'Fixture key accepted (no HTTP)' };
  }
  const base = bachsApiBase(gateway.mode);
  const res = await fetch(`${base}/v1/checkout-sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gateway.apiSecret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      pricing: { unit_amount: '1.00', currency: 'NGN' },
      success_url: 'https://example.test/success',
      cancel_url: 'https://example.test/cancel',
    }),
  });
  if (res.status === 401) {
    return { ok: false, detail: 'Unauthorized — check API key' };
  }
  if (res.ok || res.status === 400 || res.status === 422) {
    return { ok: true, detail: `Reachable (${res.status})` };
  }
  return { ok: false, detail: `Unexpected HTTP ${res.status}` };
}

export async function applyBachsSchoolSettlement(
  client: PoolClient,
  checkout: BachsCheckout,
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
    throw new TenantAccessError('BACHS_SETTLEMENT_NO_ACTOR', 'No school account for settlement');
  }

  const paidOn = new Date().toISOString().slice(0, 10);
  if (checkout.kind === 'school_fee' || checkout.kind === 'pin_sale') {
    if (!checkout.schoolInvoiceId || !checkout.schoolStudentId) {
      throw new TenantAccessError('BACHS_CHECKOUT_INVALID', 'fee checkout missing invoice');
    }
    await recordGatewayConfirmedPayment(client, schoolActor, {
      studentId: checkout.schoolStudentId,
      amountKobo: checkout.amountKobo,
      paidOn,
      referenceText: checkout.reference,
      idempotencyKey: `bachs_${checkout.reference}`.slice(0, 80),
      allocations: [{ invoiceId: checkout.schoolInvoiceId, amountKobo: checkout.amountKobo }],
      source: 'bachs_webhook',
    });
    if (checkout.kind === 'pin_sale' && checkout.schoolPinSaleId) {
      await issueResultPinSale(client, schoolActor, checkout.schoolPinSaleId, 'bachs_webhook');
    }
  }
}

export async function resolveBachsGatewayForCheckout(pool: Pool): Promise<PlatformPaymentGatewayInternal> {
  const def = await getDefaultPlatformPaymentGateway(pool);
  if (!def || def.provider !== 'bachs') {
    throw new TenantAccessError(
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Platform default gateway is not Bachs',
    );
  }
  if (def.status !== 'ready' || !def.apiSecret) {
    throw new TenantAccessError('BACHS_NOT_CONFIGURED', 'Bachs gateway is not ready');
  }
  return def;
}