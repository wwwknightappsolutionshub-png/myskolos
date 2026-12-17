/**
 * Flutterwave v3 standard checkout + webhooks (developer.flutterwave.com, 2026-12-17).
 * API base: https://api.flutterwave.com/v3 (test vs live via secret key prefix).
 * Init: POST /v3/payments → data.link hosted URL.
 * Webhook: event charge.completed, header verif-hash equals dashboard secret hash.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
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

export const FLUTTERWAVE_API_BASE = 'https://api.flutterwave.com/v3';

export const FLUTTERWAVE_CHECKOUT_KINDS = ['school_fee', 'pin_sale', 'saas_subscription'] as const;
export type FlutterwaveCheckoutKind = (typeof FLUTTERWAVE_CHECKOUT_KINDS)[number];

export type FlutterwaveCheckout = {
  id: string;
  tenantId: string;
  kind: FlutterwaveCheckoutKind;
  reference: string;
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

function mapCheckout(row: Record<string, unknown>): FlutterwaveCheckout {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    kind: row.kind as FlutterwaveCheckoutKind,
    reference: String(row.reference),
    amountKobo: Number(row.amount_kobo),
    currency: String(row.currency),
    status: row.status as FlutterwaveCheckout['status'],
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

export function koboToNgnAmountString(kobo: number): string {
  return (kobo / 100).toFixed(2);
}

export function parseFlutterwaveAmountToKobo(amount: unknown): number {
  const n = Number(String(amount ?? '').replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) {
    throw new TenantAccessError('FLUTTERWAVE_AMOUNT_INVALID', 'Invalid Flutterwave amount');
  }
  return Math.round(n * 100);
}

/** v3 verif-hash: secret hash sent verbatim in header (constant-time compare). */
export function verifyFlutterwaveVerifHash(
  headerValue: string | undefined,
  secretHash: string,
): boolean {
  if (!headerValue || !secretHash) return false;
  try {
    const a = Buffer.from(headerValue.trim());
    const b = Buffer.from(secretHash.trim());
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function isFlutterwaveFixtureApiKey(apiSecret: string | null): boolean {
  return apiSecret === 'test_fixture' || (apiSecret?.startsWith('test_fixture:') ?? false);
}

export function flutterwaveEventDedupeId(event: string, txRef: string, dataId: unknown): string {
  const idPart = dataId != null ? String(dataId) : '';
  const raw = `${event}:${txRef}:${idPart}`;
  return createHash('sha256').update(raw).digest('hex').slice(0, 64);
}

export async function createFlutterwaveCheckoutRow(
  pool: Pool,
  input: {
    tenantId: string;
    kind: FlutterwaveCheckoutKind;
    amountKobo: number;
    email: string;
    schoolInvoiceId?: string | null;
    schoolStudentId?: string | null;
    schoolPinSaleId?: string | null;
    saasSubscriptionId?: string | null;
    initiatedBySchoolAccountId?: string | null;
    initiatedByPlatformAccountId?: string | null;
  },
): Promise<FlutterwaveCheckout> {
  const id = newId();
  const reference = `flw_${id.replace(/-/g, '').slice(0, 20)}`;
  const result = await pool.query(
    `INSERT INTO platform_flutterwave_checkouts (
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

export async function getFlutterwaveCheckoutByReference(
  pool: Pool,
  reference: string,
): Promise<FlutterwaveCheckout | null> {
  const result = await pool.query(`SELECT * FROM platform_flutterwave_checkouts WHERE reference = $1`, [
    reference,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapCheckout(row) : null;
}

export async function markFlutterwaveCheckoutInitialized(
  pool: Pool,
  id: string,
  checkoutUrl: string,
): Promise<FlutterwaveCheckout> {
  const result = await pool.query(
    `UPDATE platform_flutterwave_checkouts
     SET status = 'initialized', checkout_url = $2, updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [id, checkoutUrl],
  );
  if (!result.rows[0]) {
    throw new TenantAccessError('FLUTTERWAVE_CHECKOUT_NOT_FOUND', 'checkout not found');
  }
  return mapCheckout(result.rows[0] as Record<string, unknown>);
}

export async function markFlutterwaveCheckoutPaid(
  pool: Pool,
  reference: string,
  flwTxId: number | null,
): Promise<FlutterwaveCheckout> {
  const result = await pool.query(
    `UPDATE platform_flutterwave_checkouts
     SET status = 'paid', paid_at = now(), flw_tx_id = COALESCE($2, flw_tx_id), updated_at = now()
     WHERE reference = $1 AND status <> 'paid'
     RETURNING *`,
    [reference, flwTxId],
  );
  if (!result.rows[0]) {
    throw new TenantAccessError('FLUTTERWAVE_CHECKOUT_NOT_FOUND', 'checkout not found');
  }
  return mapCheckout(result.rows[0] as Record<string, unknown>);
}

export async function recordFlutterwaveEvent(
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
      `INSERT INTO platform_flutterwave_events (id, event_id, reference, event_type, checkout_id, outcome)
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

export type FlutterwaveSchoolSplit = {
  subaccountId: string;
  platformFeeKobo: number | null;
};

export function buildFlutterwavePaymentBody(input: {
  amountKobo: number;
  email: string;
  reference: string;
  redirectUrl: string;
  customerName?: string | null;
  schoolSplit: FlutterwaveSchoolSplit | null;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    tx_ref: input.reference,
    amount: koboToNgnAmountString(input.amountKobo),
    currency: 'NGN',
    redirect_url: input.redirectUrl,
    customer: {
      email: input.email,
      ...(input.customerName ? { name: input.customerName } : {}),
    },
    customizations: {
      title: 'MySkolOS school fees',
    },
  };
  if (input.schoolSplit?.subaccountId) {
    const entry: Record<string, unknown> = {
      id: input.schoolSplit.subaccountId,
      transaction_split_ratio: 1,
    };
    if (input.schoolSplit.platformFeeKobo != null && input.schoolSplit.platformFeeKobo > 0) {
      entry.transaction_charge_type = 'flat_subaccount';
      entry.transaction_charge = Number(input.schoolSplit.platformFeeKobo) / 100;
    }
    body.subaccounts = [entry];
  }
  return body;
}

export async function flutterwaveHttpCreatePayment(
  gateway: PlatformPaymentGatewayInternal,
  body: Record<string, unknown>,
): Promise<{ checkoutUrl: string }> {
  if (!gateway.apiSecret) {
    throw new TenantAccessError('FLUTTERWAVE_NOT_CONFIGURED', 'Flutterwave API secret is not configured');
  }
  if (isFlutterwaveFixtureApiKey(gateway.apiSecret)) {
    const ref = String(body.tx_ref ?? 'fixture');
    return {
      checkoutUrl: `https://checkout.flutterwave.com/v3/hosted/pay/fixture_${ref.slice(0, 12)}`,
    };
  }
  const res = await fetch(`${FLUTTERWAVE_API_BASE}/payments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gateway.apiSecret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    status?: string;
    message?: string;
    data?: { link?: string };
  };
  const link = json.data?.link;
  if (!res.ok || json.status !== 'success' || !link) {
    throw new TenantAccessError(
      'FLUTTERWAVE_INITIALIZE_FAILED',
      json.message || 'Flutterwave payment init failed',
    );
  }
  return { checkoutUrl: link };
}

export async function flutterwaveHttpVerifyTransaction(
  gateway: PlatformPaymentGatewayInternal,
  transactionId: string | number,
): Promise<{
  status: string;
  amountKobo: number | null;
  currency: string | null;
  txRef: string | null;
}> {
  if (isFlutterwaveFixtureApiKey(gateway.apiSecret)) {
    return { status: 'successful', amountKobo: null, currency: 'NGN', txRef: null };
  }
  if (!gateway.apiSecret) {
    throw new TenantAccessError('FLUTTERWAVE_NOT_CONFIGURED', 'Flutterwave API secret is not configured');
  }
  const res = await fetch(
    `${FLUTTERWAVE_API_BASE}/transactions/${encodeURIComponent(String(transactionId))}/verify`,
    { headers: { Authorization: `Bearer ${gateway.apiSecret}` } },
  );
  const json = (await res.json().catch(() => ({}))) as {
    status?: string;
    data?: { status?: string; amount?: number | string; currency?: string; tx_ref?: string };
    message?: string;
  };
  if (!res.ok || json.status !== 'success') {
    throw new TenantAccessError(
      'FLUTTERWAVE_VERIFY_FAILED',
      json.message || 'Flutterwave transaction verify failed',
    );
  }
  const amountKobo =
    json.data?.amount != null ? parseFlutterwaveAmountToKobo(json.data.amount) : null;
  return {
    status: String(json.data?.status ?? ''),
    amountKobo,
    currency: json.data?.currency ? String(json.data.currency) : null,
    txRef: json.data?.tx_ref ? String(json.data.tx_ref) : null,
  };
}

export async function testFlutterwaveGatewayConnection(
  gateway: PlatformPaymentGatewayInternal,
): Promise<{ ok: boolean; detail: string }> {
  if (!gateway.apiSecret) {
    return { ok: false, detail: 'API secret not configured' };
  }
  if (isFlutterwaveFixtureApiKey(gateway.apiSecret)) {
    return { ok: true, detail: 'Fixture key accepted (no HTTP)' };
  }
  const res = await fetch(`${FLUTTERWAVE_API_BASE}/banks/NG`, {
    headers: { Authorization: `Bearer ${gateway.apiSecret}` },
  });
  if (res.status === 401) {
    return { ok: false, detail: 'Unauthorized — check secret key' };
  }
  if (res.ok) {
    return { ok: true, detail: 'Reachable (banks list)' };
  }
  return { ok: false, detail: `Unexpected HTTP ${res.status}` };
}

export async function applyFlutterwaveSchoolSettlement(
  client: PoolClient,
  checkout: FlutterwaveCheckout,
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
    throw new TenantAccessError('FLUTTERWAVE_SETTLEMENT_NO_ACTOR', 'No school account for settlement');
  }

  const paidOn = new Date().toISOString().slice(0, 10);
  if (checkout.kind === 'school_fee' || checkout.kind === 'pin_sale') {
    if (!checkout.schoolInvoiceId || !checkout.schoolStudentId) {
      throw new TenantAccessError('FLUTTERWAVE_CHECKOUT_INVALID', 'fee checkout missing invoice');
    }
    await recordGatewayConfirmedPayment(client, schoolActor, {
      studentId: checkout.schoolStudentId,
      amountKobo: checkout.amountKobo,
      paidOn,
      referenceText: checkout.reference,
      idempotencyKey: `flw_${checkout.reference}`.slice(0, 80),
      allocations: [{ invoiceId: checkout.schoolInvoiceId, amountKobo: checkout.amountKobo }],
      source: 'flutterwave_webhook',
    });
    if (checkout.kind === 'pin_sale' && checkout.schoolPinSaleId) {
      await issueResultPinSale(client, schoolActor, checkout.schoolPinSaleId, 'flutterwave_webhook');
    }
  }
}