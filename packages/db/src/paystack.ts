/**
 * Wave 9 Paystack checkouts. Control-plane routing + SaaS ledger.
 * School fee/PIN/payroll application runs in the tenant DB after webhook verify.
 * Never stores Paystack secret material — only env:/file: secret_ref.
 */
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { resolveSecretRef } from './secrets.js';
import {
  openStoredProviderCredential,
  rewriteLegacyProviderCredential,
  sealOptionalProviderCredential,
  withControlTransaction,
  writeCredentialAudit,
} from './provider-credential-security.js';

export const PAYSTACK_ADAPTERS = ['none', 'outbox', 'live'] as const;
export type PaystackAdapter = (typeof PAYSTACK_ADAPTERS)[number];
export const PAYSTACK_CHECKOUT_KINDS = [
  'school_fee',
  'pin_sale',
  'payroll_payout',
  'saas_subscription',
] as const;
export type PaystackCheckoutKind = (typeof PAYSTACK_CHECKOUT_KINDS)[number];

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PaystackSettingsPublic = {
  adapter: PaystackAdapter;
  secretRefConfigured: boolean;
  webhookSecretRefConfigured: boolean;
  publicKeyRefConfigured: boolean;
  updatedAt: string;
};

export type PaystackSettingsInternal = PaystackSettingsPublic & {
  secretRef: string | null;
  webhookSecretRef: string | null;
  publicKeyRef: string | null;
};

export type PaystackCheckout = {
  id: string;
  tenantId: string;
  kind: PaystackCheckoutKind;
  reference: string;
  amountKobo: number;
  currency: string;
  status: 'pending' | 'initialized' | 'paid' | 'failed';
  email: string | null;
  schoolInvoiceId: string | null;
  schoolStudentId: string | null;
  schoolPinSaleId: string | null;
  schoolPayrollRunId: string | null;
  saasSubscriptionId: string | null;
  initiatedBySchoolAccountId: string | null;
  initiatedByPlatformAccountId: string | null;
  authorizationUrl: string | null;
  accessCode: string | null;
  paidAt: string | null;
  createdAt: string;
  /** False until a named provider is configured and a live payment is verified. */
  liveConnection: false;
};

function requireUuid(value: string, field: string): string {
  const v = String(value ?? '').trim();
  if (!UUID_RE.test(v)) {
    throw new TenantAccessError('VALIDATION_ERROR', `${field} must be a UUID`);
  }
  return v;
}

function assertSecretRef(raw: string | null | undefined): string | null {
  const t = String(raw ?? '').trim();
  if (!t) return null;
  if (t.startsWith('sk_') || t.includes('sk_live') || t.includes('sk_test')) {
    throw new TenantAccessError(
      'PAYSTACK_SECRET_REF_INVALID',
      'Store an env: or file: reference — never a Paystack secret key',
    );
  }
  if (!t.startsWith('env:') && !t.startsWith('file:')) {
    throw new TenantAccessError(
      'PAYSTACK_SECRET_REF_INVALID',
      'Secrets must use env: or file: secret_ref',
    );
  }
  return t;
}

function mapCheckout(row: Record<string, unknown>): PaystackCheckout {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    kind: row.kind as PaystackCheckoutKind,
    reference: String(row.reference),
    amountKobo: Number(row.amount_kobo),
    currency: String(row.currency),
    status: row.status as PaystackCheckout['status'],
    email: row.email == null ? null : String(row.email),
    schoolInvoiceId: row.school_invoice_id == null ? null : String(row.school_invoice_id),
    schoolStudentId: row.school_student_id == null ? null : String(row.school_student_id),
    schoolPinSaleId: row.school_pin_sale_id == null ? null : String(row.school_pin_sale_id),
    schoolPayrollRunId: row.school_payroll_run_id == null ? null : String(row.school_payroll_run_id),
    saasSubscriptionId: row.saas_subscription_id == null ? null : String(row.saas_subscription_id),
    initiatedBySchoolAccountId:
      row.initiated_by_school_account_id == null
        ? null
        : String(row.initiated_by_school_account_id),
    initiatedByPlatformAccountId:
      row.initiated_by_platform_account_id == null
        ? null
        : String(row.initiated_by_platform_account_id),
    authorizationUrl: row.authorization_url == null ? null : String(row.authorization_url),
    accessCode: row.access_code == null ? null : String(row.access_code),
    paidAt: row.paid_at ? new Date(String(row.paid_at)).toISOString() : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
    liveConnection: false,
  };
}

async function revealPaystackRef(
  pool: Pool,
  raw: unknown,
  column: 'secret_ref' | 'webhook_secret_ref' | 'public_key_ref',
): Promise<string | null> {
  if (raw == null) return null;
  const stored = String(raw);
  if (!stored) return null;
  const opened = openStoredProviderCredential(stored);
  if (opened.legacy) {
    await rewriteLegacyProviderCredential(
      pool,
      `UPDATE platform_paystack_settings SET ${column} = $1 WHERE id = 1 AND ${column} = $2`,
      opened.sealed,
      stored,
    );
  }
  return opened.value;
}

/** EX-12: card payments are connected only when platform secret + school opt-in + subaccount exist. */
export async function schoolPaystackUiConnected(
  controlPool: Pool,
  client: import('pg').PoolClient,
): Promise<boolean> {
  const platform = await getPaystackSettings(controlPool);
  if (!platform.secretRefConfigured || platform.adapter === 'none') return false;
  const school = await client.query(
    `SELECT accept_paystack, paystack_subaccount_code FROM school_payment_setup WHERE id = 1`,
  );
  const row = school.rows[0];
  if (!row?.accept_paystack) return false;
  const code = row.paystack_subaccount_code;
  return typeof code === 'string' && code.trim().length > 0;
}

export async function getPaystackSettings(pool: Pool): Promise<PaystackSettingsPublic> {
  const result = await pool.query(
    `SELECT adapter, (secret_ref IS NOT NULL AND secret_ref <> '') AS secret_ref_configured,
            (webhook_secret_ref IS NOT NULL AND webhook_secret_ref <> '') AS webhook_secret_ref_configured,
            (public_key_ref IS NOT NULL AND public_key_ref <> '') AS public_key_ref_configured,
            updated_at
     FROM platform_paystack_settings WHERE id = 1`,
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    return {
      adapter: 'none',
      secretRefConfigured: false,
      webhookSecretRefConfigured: false,
      publicKeyRefConfigured: false,
      updatedAt: new Date(0).toISOString(),
    };
  }
  return {
    adapter: (PAYSTACK_ADAPTERS.includes(row.adapter as PaystackAdapter)
      ? row.adapter
      : 'none') as PaystackAdapter,
    secretRefConfigured: Boolean(row.secret_ref_configured),
    webhookSecretRefConfigured: Boolean(row.webhook_secret_ref_configured),
    publicKeyRefConfigured: Boolean(row.public_key_ref_configured),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date(0).toISOString(),
  };
}

export async function getPaystackSettingsInternal(pool: Pool): Promise<PaystackSettingsInternal> {
  const result = await pool.query(`SELECT * FROM platform_paystack_settings WHERE id = 1`);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    return {
      adapter: 'none',
      secretRefConfigured: false,
      webhookSecretRefConfigured: false,
      publicKeyRefConfigured: false,
      updatedAt: new Date(0).toISOString(),
      secretRef: null,
      webhookSecretRef: null,
      publicKeyRef: null,
    };
  }
  const secretRef = await revealPaystackRef(pool, row.secret_ref, 'secret_ref');
  const webhookSecretRef = await revealPaystackRef(pool, row.webhook_secret_ref, 'webhook_secret_ref');
  const publicKeyRef = await revealPaystackRef(pool, row.public_key_ref, 'public_key_ref');
  return {
    adapter: (PAYSTACK_ADAPTERS.includes(row.adapter as PaystackAdapter)
      ? row.adapter
      : 'none') as PaystackAdapter,
    secretRefConfigured: Boolean(secretRef),
    webhookSecretRefConfigured: Boolean(webhookSecretRef),
    publicKeyRefConfigured: Boolean(publicKeyRef),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date(0).toISOString(),
    secretRef,
    webhookSecretRef,
    publicKeyRef,
  };
}

async function paystackSecretColumnPresent(pool: Pool): Promise<boolean> {
  const result = await pool.query(
    `SELECT (secret_ref IS NOT NULL AND btrim(secret_ref) <> '') AS present
     FROM platform_paystack_settings WHERE id = 1`,
  );
  return Boolean(result.rows[0]?.present);
}

export async function upsertPaystackSettings(
  pool: Pool,
  input: {
    actorId: string;
    adapter: PaystackAdapter;
    secretRef?: string | null | undefined;
    webhookSecretRef?: string | null | undefined;
    publicKeyRef?: string | null | undefined;
  },
): Promise<PaystackSettingsPublic> {
  if (!PAYSTACK_ADAPTERS.includes(input.adapter)) {
    throw new TenantAccessError('PAYSTACK_ADAPTER_INVALID', 'adapter must be none, outbox, or live');
  }
  if (input.adapter === 'outbox') {
    assertPaystackOutboxAdapterAllowed();
  }
  const replaceSecret = input.secretRef !== undefined;
  const replaceWebhook = input.webhookSecretRef !== undefined;
  const replacePublic = input.publicKeyRef !== undefined;
  let secretRef: string | null;
  let webhookSecretRef: string | null;
  let publicKeyRef: string | null;
  try {
    secretRef = replaceSecret ? sealOptionalProviderCredential(assertSecretRef(input.secretRef)) : null;
    webhookSecretRef = replaceWebhook
      ? sealOptionalProviderCredential(assertSecretRef(input.webhookSecretRef))
      : null;
    publicKeyRef = replacePublic ? sealOptionalProviderCredential(assertSecretRef(input.publicKeyRef)) : null;
  } catch (err) {
    await writeCredentialAudit(pool, {
      actorId: input.actorId,
      action: 'platform.paystack.settings.update',
      outcome: 'failed',
      target: 'platform_paystack_settings',
      targetId: '1',
      code: err instanceof TenantAccessError ? err.code : 'PAYSTACK_SECRET_REF_INVALID',
    });
    throw err;
  }
  const storedSecretPresent =
    input.adapter === 'live' && !replaceSecret ? await paystackSecretColumnPresent(pool) : false;
  if (input.adapter === 'live' && !(replaceSecret ? Boolean(secretRef) : storedSecretPresent)) {
    await writeCredentialAudit(pool, {
      actorId: input.actorId,
      action: 'platform.paystack.settings.update',
      outcome: 'failed',
      target: 'platform_paystack_settings',
      targetId: '1',
      code: 'PAYSTACK_LIVE_INCOMPLETE',
    });
    throw new TenantAccessError(
      'PAYSTACK_LIVE_INCOMPLETE',
      'live adapter requires an env: or file: secret_ref',
    );
  }
  await withControlTransaction(pool, async (tx) => {
    await tx.query(
      `INSERT INTO platform_paystack_settings
       (id, adapter, secret_ref, webhook_secret_ref, public_key_ref, updated_at, updated_by_platform_account_id)
     VALUES (1,$1,$2,$3,$4,now(),$5)
     ON CONFLICT (id) DO UPDATE SET
       adapter = EXCLUDED.adapter,
       secret_ref = CASE WHEN $6 THEN EXCLUDED.secret_ref ELSE platform_paystack_settings.secret_ref END,
       webhook_secret_ref = CASE WHEN $7 THEN EXCLUDED.webhook_secret_ref ELSE platform_paystack_settings.webhook_secret_ref END,
       public_key_ref = CASE WHEN $8 THEN EXCLUDED.public_key_ref ELSE platform_paystack_settings.public_key_ref END,
       updated_at = now(),
       updated_by_platform_account_id = EXCLUDED.updated_by_platform_account_id`,
      [
        input.adapter,
        secretRef,
        webhookSecretRef,
        publicKeyRef,
        input.actorId,
        replaceSecret,
        replaceWebhook,
        replacePublic,
      ],
    );
    await writeCredentialAudit(tx, {
      actorId: input.actorId,
      action: 'platform.paystack.settings.update',
      outcome: 'ok',
      target: 'platform_paystack_settings',
      targetId: '1',
      code: input.adapter,
    });
  });
  return getPaystackSettings(pool);
}

export function assertPaystackOutboxAdapterAllowed(
  nodeEnv: string | undefined = process.env.NODE_ENV,
): void {
  if (nodeEnv === 'production') {
    throw new TenantAccessError(
      'PAYSTACK_OUTBOX_FORBIDDEN',
      'outbox adapter is lab-only and is forbidden in production',
    );
  }
}

export function resolvePaystackLiveSecret(secretRef: string | null): string {
  if (!secretRef) {
    throw new TenantAccessError(
      'PAYSTACK_LIVE_INCOMPLETE',
      'live adapter requires an env: or file: secret_ref',
    );
  }
  try {
    const value = resolveSecretRef(secretRef);
    if (!value.trim()) {
      throw new TenantAccessError('PAYSTACK_LIVE_INCOMPLETE', 'Paystack secret_ref resolved empty');
    }
    return value;
  } catch (err) {
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError(
      'PAYSTACK_LIVE_INCOMPLETE',
      'Paystack secret_ref could not be resolved',
    );
  }
}

export async function createPaystackCheckout(
  pool: Pool,
  input: {
    tenantId: string;
    kind: PaystackCheckoutKind;
    amountKobo: number;
    email?: string | null;
    schoolInvoiceId?: string | null;
    schoolStudentId?: string | null;
    schoolPinSaleId?: string | null;
    schoolPayrollRunId?: string | null;
    saasSubscriptionId?: string | null;
    initiatedBySchoolAccountId?: string | null;
    initiatedByPlatformAccountId?: string | null;
  },
): Promise<PaystackCheckout> {
  const settings = await getPaystackSettingsInternal(pool);
  if (settings.adapter === 'none') {
    throw new TenantAccessError('PAYSTACK_DISABLED', 'Paystack adapter is none');
  }
  if (settings.adapter === 'live') {
    resolvePaystackLiveSecret(settings.secretRef);
  }
  const amount = Math.trunc(Number(input.amountKobo));
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new TenantAccessError('MONEY_INVALID', 'amount must be positive kobo');
  }
  const id = newId();
  const reference = `msk${id.replace(/-/g, '')}`;
  if (input.kind === 'saas_subscription' && !input.saasSubscriptionId) {
    throw new TenantAccessError('PAYSTACK_CHECKOUT_INVALID', 'SaaS checkout needs a subscription id');
  }
  if (input.kind !== 'saas_subscription' && input.saasSubscriptionId) {
    throw new TenantAccessError(
      'PAYSTACK_LEDGER_SEPARATION',
      'SaaS subscription ids cannot attach to school-fee checkouts',
    );
  }
  await pool.query(
    `INSERT INTO platform_paystack_checkouts (
       id, tenant_id, kind, reference, amount_kobo, currency, status, email,
       school_invoice_id, school_student_id, school_pin_sale_id, school_payroll_run_id,
       saas_subscription_id, initiated_by_school_account_id, initiated_by_platform_account_id
     ) VALUES ($1,$2,$3,$4,$5,'NGN','pending',$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      id,
      requireUuid(input.tenantId, 'tenantId'),
      input.kind,
      reference,
      amount,
      input.email?.trim() || null,
      input.schoolInvoiceId ?? null,
      input.schoolStudentId ?? null,
      input.schoolPinSaleId ?? null,
      input.schoolPayrollRunId ?? null,
      input.saasSubscriptionId ?? null,
      input.initiatedBySchoolAccountId ?? null,
      input.initiatedByPlatformAccountId ?? null,
    ],
  );
  const row = await pool.query(`SELECT * FROM platform_paystack_checkouts WHERE id = $1`, [id]);
  return mapCheckout(row.rows[0] as Record<string, unknown>);
}

export async function markPaystackCheckoutInitialized(
  pool: Pool,
  checkoutId: string,
  input: { authorizationUrl: string; accessCode: string },
): Promise<PaystackCheckout> {
  await pool.query(
    `UPDATE platform_paystack_checkouts
     SET status = 'initialized', authorization_url = $2, access_code = $3, updated_at = now()
     WHERE id = $1 AND status IN ('pending', 'initialized')`,
    [checkoutId, input.authorizationUrl.slice(0, 500), input.accessCode.slice(0, 80)],
  );
  return getPaystackCheckoutById(pool, checkoutId);
}

export async function getPaystackCheckoutById(pool: Pool, id: string): Promise<PaystackCheckout> {
  const row = await pool.query(`SELECT * FROM platform_paystack_checkouts WHERE id = $1`, [id]);
  if (!row.rows[0]) throw new TenantAccessError('PAYSTACK_CHECKOUT_NOT_FOUND', 'checkout not found');
  return mapCheckout(row.rows[0] as Record<string, unknown>);
}

export async function getPaystackCheckoutByReference(
  pool: Pool,
  reference: string,
): Promise<PaystackCheckout | null> {
  const row = await pool.query(`SELECT * FROM platform_paystack_checkouts WHERE reference = $1`, [
    String(reference ?? '').trim(),
  ]);
  if (!row.rows[0]) return null;
  return mapCheckout(row.rows[0] as Record<string, unknown>);
}

export async function recordPaystackEvent(
  pool: Pool,
  input: {
    eventId: string;
    reference: string;
    eventName: string;
    checkoutId: string | null;
    outcome: 'applied' | 'duplicate' | 'ignored' | 'rejected';
  },
): Promise<'inserted' | 'duplicate'> {
  const eventId = String(input.eventId ?? '').trim().slice(0, 120);
  if (eventId.length < 4) {
    throw new TenantAccessError('PAYSTACK_EVENT_INVALID', 'event id required');
  }
  const id = newId();
  try {
    await pool.query(
      `INSERT INTO platform_paystack_events
         (id, event_id, reference, event_name, checkout_id, outcome)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, eventId, input.reference, input.eventName, input.checkoutId, input.outcome],
    );
    return 'inserted';
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return 'duplicate';
    throw err;
  }
}

export async function markPaystackCheckoutFailed(pool: Pool, checkoutId: string): Promise<PaystackCheckout> {
  await pool.query(
    `UPDATE platform_paystack_checkouts
     SET status = 'failed', updated_at = now()
     WHERE id = $1 AND status IN ('pending', 'initialized')`,
    [checkoutId],
  );
  return getPaystackCheckoutById(pool, checkoutId);
}

export async function markPaystackCheckoutPaid(pool: Pool, checkoutId: string): Promise<PaystackCheckout> {
  await pool.query(
    `UPDATE platform_paystack_checkouts
     SET status = 'paid', paid_at = now(), updated_at = now()
     WHERE id = $1`,
    [checkoutId],
  );
  return getPaystackCheckoutById(pool, checkoutId);
}

export async function markSaasSubscriptionPaidPaystack(
  pool: Pool,
  input: { actorId: string | null; subscriptionId: string },
): Promise<{ id: string; status: string; tenantId: string }> {
  const updated = await pool.query(
    `UPDATE platform_subscription_records
     SET status = 'paid_paystack', updated_at = now()
     WHERE id = $1 AND status IN ('draft', 'issued', 'overdue')
     RETURNING id, status, tenant_id, amount_minor`,
    [input.subscriptionId],
  );
  if (!updated.rowCount) {
    const existing = await pool.query(
      `SELECT id, status, tenant_id FROM platform_subscription_records WHERE id = $1`,
      [input.subscriptionId],
    );
    if (!existing.rows[0]) throw new TenantAccessError('SUBSCRIPTION_NOT_FOUND', 'Unknown record');
    if (String(existing.rows[0].status) === 'paid_paystack') {
      return {
        id: String(existing.rows[0].id),
        status: 'paid_paystack',
        tenantId: String(existing.rows[0].tenant_id),
      };
    }
    throw new TenantAccessError('SUBSCRIPTION_STATUS_INVALID', 'subscription cannot be marked paid');
  }
  return {
    id: String(updated.rows[0]!.id),
    status: String(updated.rows[0]!.status),
    tenantId: String(updated.rows[0]!.tenant_id),
  };
}

export async function insertSchoolPaystackIntent(
  client: PoolClient,
  input: {
    id: string;
    kind: 'school_fee' | 'pin_sale' | 'payroll_payout';
    reference: string;
    amountKobo: number;
    invoiceId?: string | null | undefined;
    studentId?: string | null | undefined;
    pinSaleId?: string | null | undefined;
    payrollRunId?: string | null | undefined;
    initiatedBy: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO paystack_checkout_intents (
       id, kind, reference, amount_kobo, status, invoice_id, student_id, pin_sale_id,
       payroll_run_id, initiated_by
     ) VALUES ($1,$2,$3,$4,'initialized',$5,$6,$7,$8,$9)`,
    [
      input.id,
      input.kind,
      input.reference,
      input.amountKobo,
      input.invoiceId ?? null,
      input.studentId ?? null,
      input.pinSaleId ?? null,
      input.payrollRunId ?? null,
      input.initiatedBy,
    ],
  );
}

export async function markSchoolPaystackIntentPaid(
  client: PoolClient,
  reference: string,
): Promise<void> {
  await client.query(
    `UPDATE paystack_checkout_intents SET status = 'paid', paid_at = now() WHERE reference = $1`,
    [reference],
  );
}

export async function getSchoolPaystackPinPrice(client: PoolClient): Promise<number> {
  const row = await client.query(
    `SELECT pin_unit_price_kobo FROM school_payment_setup WHERE id = 1`,
  );
  const n = Number(row.rows[0]?.pin_unit_price_kobo ?? 50000);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new TenantAccessError('PIN_SALE_PRICE_INVALID', 'PIN unit price is not configured');
  }
  return n;
}
