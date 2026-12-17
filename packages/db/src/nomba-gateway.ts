/**
 * Nomba checkout + webhooks (developer.nomba.com, 2026-12-17). NGN-first.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { recordGatewayConfirmedPayment } from './fees.js';
import { issueResultPinSale } from './grade-logbook.js';
import { markSaasSubscriptionPaidPaystack } from './paystack.js';
import type { PlatformPaymentGatewayInternal } from './platform-payment-gateways.js';

export const NOMBA_API_LIVE = 'https://api.nomba.com';
export const NOMBA_API_SANDBOX = 'https://sandbox.nomba.com';

export const NOMBA_CHECKOUT_KINDS = ['school_fee', 'pin_sale', 'saas_subscription'] as const;
export type NombaCheckoutKind = (typeof NOMBA_CHECKOUT_KINDS)[number];

export type NombaCheckout = {
  id: string;
  tenantId: string;
  kind: NombaCheckoutKind;
  reference: string;
  nombaOrderId: string | null;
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

export type NombaSchoolSplit = {
  subaccountId: string;
  platformFeeKobo: number | null;
};

export type NombaPlatformCredentials = {
  accountId: string;
  clientId: string;
  clientSecret: string;
};

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

function mapCheckout(row: Record<string, unknown>): NombaCheckout {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    kind: row.kind as NombaCheckoutKind,
    reference: String(row.reference),
    nombaOrderId: row.nomba_order_id == null ? null : String(row.nomba_order_id),
    amountKobo: Number(row.amount_kobo),
    currency: String(row.currency),
    status: row.status as NombaCheckout['status'],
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

export function nombaApiBase(mode: 'test' | 'live'): string {
  return mode === 'live' ? NOMBA_API_LIVE : NOMBA_API_SANDBOX;
}

export function nombaCheckoutOrderPath(mode: 'test' | 'live'): string {
  return mode === 'live' ? '/v1/checkout/order' : '/sandbox/checkout/order';
}

export function isNombaFixtureApiSecret(apiSecret: string | null): boolean {
  return apiSecret === 'test_fixture' || (apiSecret?.startsWith('test_fixture:') ?? false);
}

/** Platform row: publicKey = parent accountId; apiSecret = clientId:clientSecret (encrypted). */
export function parseNombaPlatformCredentials(
  gateway: PlatformPaymentGatewayInternal,
): NombaPlatformCredentials {
  const accountId = gateway.publicKey?.trim() ?? '';
  if (!accountId) {
    throw new TenantAccessError('NOMBA_NOT_CONFIGURED', 'Nomba parent accountId missing (public key field)');
  }
  const raw = gateway.apiSecret?.trim() ?? '';
  const sep = raw.indexOf(':');
  if (sep < 1 || sep >= raw.length - 1) {
    throw new TenantAccessError('NOMBA_NOT_CONFIGURED', 'Nomba API secret must be clientId:clientSecret');
  }
  return {
    accountId,
    clientId: raw.slice(0, sep),
    clientSecret: raw.slice(sep + 1),
  };
}

export function koboToNgnMajorString(kobo: number): string {
  return (kobo / 100).toFixed(2);
}

export function parseNombaMajorAmountToKobo(amount: unknown): number {
  const n = Number(String(amount ?? '').replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) {
    throw new TenantAccessError('NOMBA_AMOUNT_INVALID', 'Invalid Nomba amount');
  }
  return Math.round(n * 100);
}

export function buildNombaCheckoutOrderBody(input: {
  amountKobo: number;
  email: string;
  reference: string;
  callbackUrl: string;
  schoolSplit: NombaSchoolSplit | null;
}): Record<string, unknown> {
  const order: Record<string, unknown> = {
    amount: koboToNgnMajorString(input.amountKobo),
    currency: 'NGN',
    orderReference: input.reference,
    callbackUrl: input.callbackUrl,
    customerEmail: input.email,
    orderMetaData: { myskolos_reference: input.reference },
  };
  if (input.schoolSplit?.subaccountId) {
    order.accountId = input.schoolSplit.subaccountId;
    if (input.schoolSplit.platformFeeKobo != null && input.schoolSplit.platformFeeKobo > 0) {
      order.splitRequest = {
        platformFee: koboToNgnMajorString(input.schoolSplit.platformFeeKobo),
      };
    }
  }
  return { order, tokenizeCard: false };
}

export type NombaWebhookPayload = {
  event_type?: string;
  requestId?: string;
  data?: {
    merchant?: { walletId?: string; userId?: string };
    transaction?: {
      transactionId?: string;
      type?: string;
      time?: string;
      responseCode?: string;
      transactionAmount?: number;
    };
    order?: { orderReference?: string; orderMetaData?: Record<string, string> };
  };
};

export function verifyNombaWebhookSignature(input: {
  payload: NombaWebhookPayload;
  rawBody: string;
  secret: string;
  nombaTimestamp: string | undefined;
  signatureHeader: string | undefined;
}): boolean {
  if (!input.signatureHeader || !input.secret || !input.nombaTimestamp) return false;
  const data = input.payload.data ?? {};
  const merchant = data.merchant ?? {};
  const transaction = data.transaction ?? {};
  let responseCode = transaction.responseCode ?? '';
  if (responseCode === 'null') responseCode = '';
  const hashingPayload = [
    input.payload.event_type ?? '',
    input.payload.requestId ?? '',
    merchant.userId ?? '',
    merchant.walletId ?? '',
    transaction.transactionId ?? '',
    transaction.type ?? '',
    transaction.time ?? '',
    responseCode,
    input.nombaTimestamp,
  ].join(':');
  const hash = createHmac('sha256', input.secret).update(hashingPayload, 'utf8').digest('base64');
  try {
    const a = Buffer.from(input.signatureHeader.trim());
    const b = Buffer.from(hash.trim());
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function extractNombaOrderReference(payload: NombaWebhookPayload): string | null {
  const order = payload.data?.order;
  if (order?.orderReference) return String(order.orderReference);
  const meta = order?.orderMetaData?.myskolos_reference;
  if (meta) return String(meta);
  return null;
}

async function nombaAccessToken(
  gateway: PlatformPaymentGatewayInternal,
  creds: NombaPlatformCredentials,
): Promise<string> {
  const cacheKey = `${gateway.id}:${gateway.mode}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const base = nombaApiBase(gateway.mode);
  const res = await fetch(`${base}/v1/auth/token/issue`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      accountId: creds.accountId,
    },
    body: JSON.stringify({
      grant_type: 'client_credentials',
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: { access_token?: string; expiresAt?: string };
    description?: string;
  };
  const token = json.data?.access_token;
  if (!res.ok || !token) {
    throw new TenantAccessError('NOMBA_AUTH_FAILED', json.description || 'Nomba token issue failed');
  }
  const expiresAt = json.data?.expiresAt
    ? new Date(json.data.expiresAt).getTime()
    : Date.now() + 3_600_000;
  tokenCache.set(cacheKey, { token, expiresAt });
  return token;
}

export async function createNombaCheckoutRow(
  pool: Pool,
  input: {
    tenantId: string;
    kind: NombaCheckoutKind;
    amountKobo: number;
    email: string;
    schoolInvoiceId?: string | null;
    schoolStudentId?: string | null;
    schoolPinSaleId?: string | null;
    saasSubscriptionId?: string | null;
    initiatedBySchoolAccountId?: string | null;
    initiatedByPlatformAccountId?: string | null;
  },
): Promise<NombaCheckout> {
  const id = newId();
  const reference = `nmb_${id.replace(/-/g, '').slice(0, 20)}`;
  const result = await pool.query(
    `INSERT INTO platform_nomba_checkouts (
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

export async function getNombaCheckoutByReference(
  pool: Pool,
  reference: string,
): Promise<NombaCheckout | null> {
  const result = await pool.query(`SELECT * FROM platform_nomba_checkouts WHERE reference = $1`, [
    reference,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapCheckout(row) : null;
}

export async function markNombaCheckoutInitialized(
  pool: Pool,
  id: string,
  input: { checkoutUrl: string; nombaOrderId: string | null },
): Promise<NombaCheckout> {
  const result = await pool.query(
    `UPDATE platform_nomba_checkouts
     SET status = 'initialized', checkout_url = $2, nomba_order_id = $3, updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [id, input.checkoutUrl, input.nombaOrderId],
  );
  if (!result.rows[0]) {
    throw new TenantAccessError('NOMBA_CHECKOUT_NOT_FOUND', 'checkout not found');
  }
  return mapCheckout(result.rows[0] as Record<string, unknown>);
}

export async function markNombaCheckoutPaid(pool: Pool, reference: string): Promise<NombaCheckout> {
  const result = await pool.query(
    `UPDATE platform_nomba_checkouts
     SET status = 'paid', paid_at = now(), updated_at = now()
     WHERE reference = $1 AND status <> 'paid'
     RETURNING *`,
    [reference],
  );
  if (!result.rows[0]) {
    throw new TenantAccessError('NOMBA_CHECKOUT_NOT_FOUND', 'checkout not found');
  }
  return mapCheckout(result.rows[0] as Record<string, unknown>);
}

export async function recordNombaEvent(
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
      `INSERT INTO platform_nomba_events (id, event_id, reference, event_type, checkout_id, outcome)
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

export async function nombaHttpCreateCheckoutOrder(
  gateway: PlatformPaymentGatewayInternal,
  body: Record<string, unknown>,
): Promise<{ checkoutUrl: string; nombaOrderId: string | null }> {
  if (isNombaFixtureApiSecret(gateway.apiSecret)) {
    const ref =
      (body.order as { orderReference?: string })?.orderReference ??
      (body.order as { orderMetaData?: { myskolos_reference?: string } })?.orderMetaData
        ?.myskolos_reference ??
      'fixture';
    return {
      nombaOrderId: `ord_fixture_${String(ref).slice(0, 8)}`,
      checkoutUrl: `https://checkout.nomba.com/sandbox/fixture_${String(ref).slice(0, 8)}`,
    };
  }
  const creds = parseNombaPlatformCredentials(gateway);
  const token = await nombaAccessToken(gateway, creds);
  const base = nombaApiBase(gateway.mode);
  const path = nombaCheckoutOrderPath(gateway.mode);
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      accountId: creds.accountId,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: { checkoutLink?: string; orderReference?: string };
    description?: string;
  };
  const link = json.data?.checkoutLink;
  if (!res.ok || !link) {
    throw new TenantAccessError(
      'NOMBA_INITIALIZE_FAILED',
      json.description || 'Nomba checkout order failed',
    );
  }
  return {
    checkoutUrl: link,
    nombaOrderId: json.data?.orderReference ?? null,
  };
}

export async function nombaHttpVerifyTransaction(
  gateway: PlatformPaymentGatewayInternal,
  transactionRef: string,
): Promise<{ status: string; orderReference: string | null; amountKobo: number | null }> {
  if (isNombaFixtureApiSecret(gateway.apiSecret)) {
    return { status: 'SUCCESS', orderReference: null, amountKobo: null };
  }
  const creds = parseNombaPlatformCredentials(gateway);
  const token = await nombaAccessToken(gateway, creds);
  const base = nombaApiBase(gateway.mode);
  const url = new URL(`${base}/v1/transactions/accounts/single`);
  url.searchParams.set('transactionRef', transactionRef);
  const res = await fetch(url, {
    headers: {
      accountId: creds.accountId,
      Authorization: `Bearer ${token}`,
    },
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: { status?: string; orderReference?: string; amount?: number | string };
    description?: string;
  };
  if (!res.ok) {
    throw new TenantAccessError(
      'NOMBA_VERIFY_FAILED',
      json.description || 'Nomba transaction verify failed',
    );
  }
  const amountRaw = json.data?.amount;
  const amountKobo =
    amountRaw != null ? parseNombaMajorAmountToKobo(amountRaw) : null;
  return {
    status: String(json.data?.status ?? '').toUpperCase(),
    orderReference: json.data?.orderReference ? String(json.data.orderReference) : null,
    amountKobo,
  };
}

export async function testNombaGatewayConnection(
  gateway: PlatformPaymentGatewayInternal,
): Promise<{ ok: boolean; detail: string }> {
  if (!gateway.apiSecret) return { ok: false, detail: 'API secret not configured' };
  if (isNombaFixtureApiSecret(gateway.apiSecret)) {
    return { ok: true, detail: 'Fixture secret accepted (no HTTP)' };
  }
  try {
    const creds = parseNombaPlatformCredentials(gateway);
    await nombaAccessToken(gateway, creds);
    return { ok: true, detail: 'Token issued (sandbox/live per mode)' };
  } catch (err) {
    const msg = err instanceof TenantAccessError ? err.message : 'Nomba auth failed';
    return { ok: false, detail: msg };
  }
}

export async function applyNombaSchoolSettlement(
  client: PoolClient,
  checkout: NombaCheckout,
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
    throw new TenantAccessError('NOMBA_SETTLEMENT_NO_ACTOR', 'No school account for settlement');
  }
  const paidOn = new Date().toISOString().slice(0, 10);
  if (checkout.kind === 'school_fee' || checkout.kind === 'pin_sale') {
    if (!checkout.schoolInvoiceId || !checkout.schoolStudentId) {
      throw new TenantAccessError('NOMBA_CHECKOUT_INVALID', 'fee checkout missing invoice');
    }
    await recordGatewayConfirmedPayment(client, schoolActor, {
      studentId: checkout.schoolStudentId,
      amountKobo: checkout.amountKobo,
      paidOn,
      referenceText: checkout.reference,
      idempotencyKey: `nmb_${checkout.reference}`.slice(0, 80),
      allocations: [{ invoiceId: checkout.schoolInvoiceId, amountKobo: checkout.amountKobo }],
      source: 'nomba_webhook',
    });
    if (checkout.kind === 'pin_sale' && checkout.schoolPinSaleId) {
      await issueResultPinSale(client, schoolActor, checkout.schoolPinSaleId, 'nomba_webhook');
    }
  }
}

export async function markSaasFromNombaCheckout(pool: Pool, checkout: NombaCheckout): Promise<void> {
  if (checkout.kind !== 'saas_subscription' || !checkout.saasSubscriptionId) return;
  await markSaasSubscriptionPaidPaystack(pool, {
    actorId: checkout.initiatedByPlatformAccountId,
    subscriptionId: checkout.saasSubscriptionId,
  });
}