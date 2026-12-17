/**
 * Wave 9 Paystack initialize + webhook apply.
 * outbox = lab files under PRIVATE_FILE_ROOT/paystack-outbox (not live charges).
 * live = Paystack HTTP only when secret_ref resolves; never invent keys.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  assertPaystackOutboxAdapterAllowed,
  createPaystackCheckout,
  getInvoice,
  getPaystackCheckoutByReference,
  getPaystackSettingsInternal,
  getPortalInvoice,
  insertSchoolPaystackIntent,
  issueResultPinSale,
  markPaystackCheckoutFailed,
  markPaystackCheckoutInitialized,
  markPaystackCheckoutPaid,
  markSaasSubscriptionPaidPaystack,
  markSchoolPaystackIntentPaid,
  recordGatewayConfirmedPayment,
  recordPaystackEvent,
  resolvePaystackLiveSecret,
  transferPayrollRun,
  assertSchoolOnlineCheckoutAllowed,
  type PaystackCheckout,
  type PaystackCheckoutKind,
} from '@myskolos/db';
import { createLogger } from '@myskolos/observability';

const log = createLogger('paystack-dispatch');

export const PAYSTACK_OUTBOX_HMAC_LAB = 'myskolos-paystack-outbox';
const OUTBOX_ID = /^[A-Za-z0-9._-]+\.json$/;
const OUTBOX_NOTE = 'Lab Paystack outbox — not live card-charge evidence';
const OUTBOX_LIST_LIMIT = 50;

function outboxRoot(): string {
  const base = process.env.PRIVATE_FILE_ROOT?.trim() || join(process.cwd(), '.data', 'private-files');
  return join(base, 'paystack-outbox');
}

export function parsePaystackOutboxId(raw: string): string | null {
  const id = String(raw ?? '').trim();
  if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) return null;
  if (!OUTBOX_ID.test(id)) return null;
  if (basename(id) !== id) return null;
  return id;
}

export function signPaystackBody(raw: string, secret: string): string {
  return createHmac('sha512', secret).update(raw).digest('hex');
}

export function outboxWebhookSecret(): string {
  const custom = process.env.MYSKOLOS_PAYSTACK_OUTBOX_HMAC?.trim();
  if (custom) {
    if (custom.length < 16) {
      throw new TenantAccessError(
        'PAYSTACK_OUTBOX_HMAC_WEAK',
        'MYSKOLOS_PAYSTACK_OUTBOX_HMAC must be at least 16 characters',
      );
    }
    return custom;
  }
  assertPaystackOutboxAdapterAllowed();
  return PAYSTACK_OUTBOX_HMAC_LAB;
}

export function assertPaystackWebhookAmount(received: unknown, expectedKobo: number): void {
  const amount = Number(received);
  if (!Number.isSafeInteger(amount) || amount !== expectedKobo) {
    throw new TenantAccessError('PAYSTACK_AMOUNT_MISMATCH', 'webhook amount does not match checkout');
  }
}

export function verifyPaystackSignature(raw: string, signature: string | undefined, secret: string): boolean {
  if (!signature) return false;
  const expected = signPaystackBody(raw, secret);
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(String(signature), 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function writeOutbox(payload: Record<string, unknown>): { path: string; id: string } {
  const dir = outboxRoot();
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const id = `${stamp}-${String(payload.purpose ?? 'checkout').replace(/[^a-z0-9_-]/gi, '_')}.json`;
  const path = join(dir, id);
  writeFileSync(path, `${JSON.stringify({ ...payload, note: OUTBOX_NOTE }, null, 2)}\n`, 'utf8');
  return { path, id };
}

export type PaystackOutboxListItem = {
  id: string;
  createdAt: string | null;
  purpose: string | null;
  reference: string | null;
  kind: string | null;
};

export function listPaystackOutbox(): { items: PaystackOutboxListItem[]; note: string } {
  const dir = outboxRoot();
  if (!existsSync(dir)) return { items: [], note: OUTBOX_NOTE };
  const names = readdirSync(dir)
    .filter((n) => parsePaystackOutboxId(n))
    .sort()
    .reverse()
    .slice(0, OUTBOX_LIST_LIMIT);
  const items: PaystackOutboxListItem[] = [];
  for (const name of names) {
    try {
      const parsed = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown>;
      items.push({
        id: name,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : null,
        purpose: typeof parsed.purpose === 'string' ? parsed.purpose : null,
        reference: typeof parsed.reference === 'string' ? parsed.reference : null,
        kind: typeof parsed.kind === 'string' ? parsed.kind : null,
      });
    } catch {
      items.push({ id: name, createdAt: null, purpose: null, reference: null, kind: null });
    }
  }
  return { items, note: OUTBOX_NOTE };
}

export function readPaystackOutboxMessage(
  rawId: string,
): { status: 'ok'; item: Record<string, unknown> } | { status: 'invalid' } | { status: 'not_found' } {
  const id = parsePaystackOutboxId(rawId);
  if (!id) return { status: 'invalid' };
  const path = join(outboxRoot(), id);
  if (!existsSync(path)) return { status: 'not_found' };
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    return { status: 'ok', item: { id, ...parsed } };
  } catch {
    return { status: 'not_found' };
  }
}

async function liveInitialize(secret: string, body: Record<string, unknown>): Promise<{
  authorizationUrl: string;
  accessCode: string;
}> {
  const res = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    status?: boolean;
    data?: { authorization_url?: string; access_code?: string };
    message?: string;
  };
  if (!res.ok || !json.status || !json.data?.authorization_url || !json.data.access_code) {
    throw new TenantAccessError(
      'PAYSTACK_INITIALIZE_FAILED',
      json.message || 'Paystack initialize failed',
    );
  }
  return {
    authorizationUrl: json.data.authorization_url,
    accessCode: json.data.access_code,
  };
}

async function liveTransfer(secret: string, body: Record<string, unknown>): Promise<{ reference: string }> {
  const res = await fetch('https://api.paystack.co/transfer', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    status?: boolean;
    data?: { reference?: string };
    message?: string;
  };
  if (!res.ok || !json.status) {
    throw new TenantAccessError(
      'PAYSTACK_TRANSFER_FAILED',
      json.message || 'Paystack transfer failed',
    );
  }
  return { reference: String(json.data?.reference ?? body.reference) };
}

export async function initializePaystackCheckout(
  pool: Pool,
  input: {
    tenantId: string;
    kind: PaystackCheckoutKind;
    amountKobo: number;
    email: string;
    schoolInvoiceId?: string | null;
    schoolStudentId?: string | null;
    schoolPinSaleId?: string | null;
    schoolPayrollRunId?: string | null;
    saasSubscriptionId?: string | null;
    initiatedBySchoolAccountId?: string | null;
    initiatedByPlatformAccountId?: string | null;
  },
  schoolClient?: PoolClient,
): Promise<PaystackCheckout> {
  const settings = await getPaystackSettingsInternal(pool);
  if (settings.adapter === 'outbox') {
    assertPaystackOutboxAdapterAllowed();
  }
  const checkout = await createPaystackCheckout(pool, input);
  if (settings.adapter === 'outbox') {
    const authorizationUrl = `https://paystack.outbox.invalid/checkout/${checkout.reference}`;
    const accessCode = `outbox_${checkout.reference}`;
    const eventName = input.kind === 'payroll_payout' ? 'transfer.success' : 'charge.success';
    writeOutbox({
      createdAt: new Date().toISOString(),
      purpose: 'initialize',
      kind: input.kind,
      reference: checkout.reference,
      amountKobo: input.amountKobo,
      tenantId: input.tenantId,
      eventName,
      authorizationUrl,
      note: OUTBOX_NOTE,
    });
    const marked = await markPaystackCheckoutInitialized(pool, checkout.id, {
      authorizationUrl,
      accessCode,
    });
    if (schoolClient && input.kind !== 'saas_subscription' && input.initiatedBySchoolAccountId) {
      await insertSchoolPaystackIntent(schoolClient, {
        id: checkout.id,
        kind: input.kind,
        reference: checkout.reference,
        amountKobo: input.amountKobo,
        invoiceId: input.schoolInvoiceId,
        studentId: input.schoolStudentId,
        pinSaleId: input.schoolPinSaleId,
        payrollRunId: input.schoolPayrollRunId,
        initiatedBy: input.initiatedBySchoolAccountId,
      });
    }
    return marked;
  }
  const secret = resolvePaystackLiveSecret(settings.secretRef);
  if (input.kind === 'payroll_payout') {
    try {
      await liveTransfer(secret, {
        source: 'balance',
        amount: input.amountKobo,
        reference: checkout.reference,
        reason: 'MySkolOS payroll payout',
      });
    } catch (err) {
      await markPaystackCheckoutFailed(pool, checkout.id);
      throw err;
    }
    const marked = await markPaystackCheckoutInitialized(pool, checkout.id, {
      authorizationUrl: '',
      accessCode: checkout.reference,
    });
    if (schoolClient && input.initiatedBySchoolAccountId) {
      await insertSchoolPaystackIntent(schoolClient, {
        id: checkout.id,
        kind: 'payroll_payout',
        reference: checkout.reference,
        amountKobo: input.amountKobo,
        payrollRunId: input.schoolPayrollRunId,
        initiatedBy: input.initiatedBySchoolAccountId,
      });
    }
    return marked;
  }
  const init = await liveInitialize(secret, {
    email: input.email,
    amount: input.amountKobo,
    reference: checkout.reference,
    currency: 'NGN',
    metadata: { tenantId: input.tenantId, kind: input.kind, checkoutId: checkout.id },
  });
  const marked = await markPaystackCheckoutInitialized(pool, checkout.id, init);
  if (schoolClient && input.kind !== 'saas_subscription' && input.initiatedBySchoolAccountId) {
    await insertSchoolPaystackIntent(schoolClient, {
      id: checkout.id,
      kind: input.kind,
      reference: checkout.reference,
      amountKobo: input.amountKobo,
      invoiceId: input.schoolInvoiceId,
      studentId: input.schoolStudentId,
      pinSaleId: input.schoolPinSaleId,
      initiatedBy: input.initiatedBySchoolAccountId,
    });
  }
  return marked;
}

async function applySchoolCheckout(
  client: PoolClient,
  checkout: PaystackCheckout,
): Promise<void> {
  const actorId = checkout.initiatedBySchoolAccountId;
  if (!actorId) {
    throw new TenantAccessError('PAYSTACK_CHECKOUT_INVALID', 'school checkout missing initiator');
  }
  const paidOn = new Date().toISOString().slice(0, 10);
  if (checkout.kind === 'school_fee' || checkout.kind === 'pin_sale') {
    if (!checkout.schoolInvoiceId || !checkout.schoolStudentId) {
      throw new TenantAccessError('PAYSTACK_CHECKOUT_INVALID', 'fee checkout missing invoice');
    }
    await recordGatewayConfirmedPayment(client, actorId, {
      studentId: checkout.schoolStudentId,
      amountKobo: checkout.amountKobo,
      paidOn,
      referenceText: checkout.reference,
      idempotencyKey: `psk_${checkout.reference}`.slice(0, 80),
      allocations: [{ invoiceId: checkout.schoolInvoiceId, amountKobo: checkout.amountKobo }],
      source: 'paystack_webhook',
    });
    if (checkout.kind === 'pin_sale' && checkout.schoolPinSaleId) {
      await issueResultPinSale(client, actorId, checkout.schoolPinSaleId, 'paystack_webhook');
    }
  } else if (checkout.kind === 'payroll_payout') {
    if (!checkout.schoolPayrollRunId) {
      throw new TenantAccessError('PAYSTACK_CHECKOUT_INVALID', 'payroll checkout missing run');
    }
    await transferPayrollRun(client, actorId, checkout.schoolPayrollRunId, checkout.reference, {
      source: 'paystack_webhook',
    });
  }
  await markSchoolPaystackIntentPaid(client, checkout.reference);
}

export async function applyPaystackWebhook(input: {
  controlPool: Pool;
  registry: TenantRegistry;
  connections: TenantConnectionManager;
  rawBody: string;
  signature: string | undefined;
}): Promise<{ outcome: 'applied' | 'duplicate' | 'ignored'; code?: string }> {
  const settings = await getPaystackSettingsInternal(input.controlPool);
  if (settings.adapter === 'none') {
    throw new TenantAccessError('PAYSTACK_DISABLED', 'Paystack adapter is none');
  }
  if (settings.adapter === 'outbox') {
    assertPaystackOutboxAdapterAllowed();
  }
  const secret =
    settings.adapter === 'outbox'
      ? outboxWebhookSecret()
      : resolvePaystackLiveSecret(settings.webhookSecretRef ?? settings.secretRef);
  if (!verifyPaystackSignature(input.rawBody, input.signature, secret)) {
    throw new TenantAccessError('PAYSTACK_SIGNATURE_INVALID', 'webhook signature rejected');
  }
  let parsed: {
    event?: string;
    data?: { id?: string | number; reference?: string; amount?: number; status?: string };
  };
  try {
    parsed = JSON.parse(input.rawBody) as typeof parsed;
  } catch {
    throw new TenantAccessError('PAYSTACK_EVENT_INVALID', 'webhook body is not JSON');
  }
  const eventName = String(parsed.event ?? '');
  const reference = String(parsed.data?.reference ?? '').trim();
  const eventId = String(parsed.data?.id ?? '').trim() || `${eventName}:${reference}`;
  if (!reference) {
    throw new TenantAccessError('PAYSTACK_EVENT_INVALID', 'reference required');
  }
  const checkout = await getPaystackCheckoutByReference(input.controlPool, reference);
  if (!checkout) {
    await recordPaystackEvent(input.controlPool, {
      eventId,
      reference,
      eventName,
      checkoutId: null,
      outcome: 'ignored',
    });
    return { outcome: 'ignored', code: 'PAYSTACK_CHECKOUT_UNKNOWN' };
  }
  const dup = await recordPaystackEvent(input.controlPool, {
    eventId,
    reference,
    eventName,
    checkoutId: checkout.id,
    outcome: checkout.status === 'paid' ? 'duplicate' : 'applied',
  });
  if (dup === 'duplicate' || checkout.status === 'paid') {
    return { outcome: 'duplicate' };
  }
  assertPaystackWebhookAmount(parsed.data?.amount, checkout.amountKobo);
  const chargeOk = eventName === 'charge.success' && checkout.kind !== 'payroll_payout';
  const transferOk = eventName === 'transfer.success' && checkout.kind === 'payroll_payout';
  if (!chargeOk && !transferOk) {
    await recordPaystackEvent(input.controlPool, {
      eventId: `${eventId}:ignored`,
      reference,
      eventName,
      checkoutId: checkout.id,
      outcome: 'ignored',
    });
    return { outcome: 'ignored' };
  }
  if (checkout.kind === 'saas_subscription') {
    if (!checkout.saasSubscriptionId) {
      throw new TenantAccessError('PAYSTACK_CHECKOUT_INVALID', 'SaaS checkout missing subscription');
    }
    await markSaasSubscriptionPaidPaystack(input.controlPool, {
      actorId: checkout.initiatedByPlatformAccountId,
      subscriptionId: checkout.saasSubscriptionId,
    });
  } else {
    const tenant = await input.registry.getById(checkout.tenantId);
    if (!tenant) {
      throw new TenantAccessError('TENANT_UNKNOWN', 'checkout tenant is not in the registry');
    }
    await input.connections.withTenantClient(tenant, (c) => applySchoolCheckout(c, checkout));
  }
  await markPaystackCheckoutPaid(input.controlPool, checkout.id);
  log.info({ kind: checkout.kind, reference: checkout.reference }, 'paystack_webhook_applied');
  return { outcome: 'applied' };
}

export async function startSchoolFeeCheckout(
  controlPool: Pool,
  client: PoolClient,
  input: {
    tenantId: string;
    accountId: string;
    invoiceId: string;
    studentId: string;
    amountKobo: number;
    email: string;
    successUrl: string;
    cancelUrl: string;
  },
): Promise<PaystackCheckout> {
  const { initializeOnlineCheckout } = await import('./gateway-dispatch.js');
  const checkout = await initializeOnlineCheckout(
    controlPool,
    {
      tenantId: input.tenantId,
      kind: 'school_fee',
      amountKobo: input.amountKobo,
      email: input.email,
      schoolInvoiceId: input.invoiceId,
      schoolStudentId: input.studentId,
      initiatedBySchoolAccountId: input.accountId,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
    },
    client,
  );
  return checkout as PaystackCheckout;
}

export async function startStaffFeeCheckout(
  controlPool: Pool,
  client: PoolClient,
  input: { tenantId: string; accountId: string; invoiceId: string; email: string },
): Promise<PaystackCheckout> {
  await assertSchoolOnlineCheckoutAllowed(controlPool, client);
  const settings = await getPaystackSettingsInternal(controlPool);
  if (settings.adapter === 'none') {
    throw new TenantAccessError(
      'PAYSTACK_DISABLED',
      'Online fee collection is approved, but no payment adapter is configured. Cash, bank transfer, and POS recording still work. This is not a live card charge.',
    );
  }
  const invoice = await getInvoice(client, input.accountId, input.invoiceId);
  if (invoice.outstandingKobo <= 0) {
    throw new TenantAccessError('INVOICE_NOT_PAYABLE', 'invoice is not payable');
  }
  const base = process.env.PUBLIC_WEB_ORIGIN?.trim() || 'https://school.test.localhost';
  return startSchoolFeeCheckout(controlPool, client, {
    tenantId: input.tenantId,
    accountId: input.accountId,
    invoiceId: invoice.id,
    studentId: invoice.studentId,
    amountKobo: invoice.outstandingKobo,
    email: input.email,
    successUrl: `${base}/app/fees?checkout=success`,
    cancelUrl: `${base}/app/fees?checkout=cancel`,
  });
}

export async function startFamilyFeeCheckout(
  controlPool: Pool,
  client: PoolClient,
  input: {
    tenantId: string;
    accountId: string;
    studentId: string;
    invoiceId: string;
    email: string;
    successUrl: string;
    cancelUrl: string;
  },
): Promise<PaystackCheckout> {
  const { invoice } = await getPortalInvoice(
    client,
    input.accountId,
    input.studentId,
    input.invoiceId,
  );
  if (invoice.outstandingKobo <= 0) {
    throw new TenantAccessError('INVOICE_NOT_PAYABLE', 'invoice is not payable');
  }
  return startSchoolFeeCheckout(controlPool, client, {
    tenantId: input.tenantId,
    accountId: input.accountId,
    invoiceId: invoice.id,
    studentId: invoice.studentId,
    amountKobo: invoice.outstandingKobo,
    email: input.email,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
  });
}
