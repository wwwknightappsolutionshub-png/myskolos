import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole, getSchoolProfile } from './school-setup.js';
import { getAcademicTerm } from './academics.js';
import {
  requireFeeInvoiceCreator,
  requireFeePaymentRecorder,
  requireFeeStaffBrowse,
  requireSchoolAdminFeeVoid,
} from './fee-sod.js';

/** Launch default currency. Not a legal or multi-currency policy. */
export const FEE_CURRENCY = 'NGN';
export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'pos', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const SCHEDULE_STATUSES = ['draft', 'active', 'inactive'] as const;
export type FeeScheduleStatus = (typeof SCHEDULE_STATUSES)[number];
export type InvoiceLifecycle = 'issued' | 'voided';
export type Settlement = 'unpaid' | 'partial' | 'paid';
export type PaymentStatus = 'posted' | 'reversed';
export type DiscountKind = 'fixed' | 'percent';

const MAX_KOBO = 100_000_000_000;

export function asKobo(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new TenantAccessError('MONEY_INVALID', `${field} must be an integer kobo amount`);
  }
  if (value < 0 || value > MAX_KOBO) {
    throw new TenantAccessError('MONEY_INVALID', `${field} is out of range`);
  }
  return value;
}

export function settlementOf(totalKobo: number, allocatedKobo: number): Settlement {
  if (allocatedKobo <= 0) return 'unpaid';
  if (allocatedKobo < totalKobo) return 'partial';
  return 'paid';
}

/**
 * Single discount per invoice (no stacking). Percent uses integer floor(gross * pct / 100).
 * Engineering default — not an official bursary/scholarship policy.
 */
export function computeDiscountKobo(grossKobo: number, kind: DiscountKind, value: number): number {
  const gross = asKobo(grossKobo, 'grossKobo');
  if (gross <= 0) {
    throw new TenantAccessError('DISCOUNT_INVALID', 'gross must be positive to discount');
  }
  if (kind === 'fixed') {
    const amount = asKobo(value, 'discountValue');
    if (amount <= 0)
      throw new TenantAccessError('DISCOUNT_INVALID', 'fixed discount must be positive');
    if (amount > gross) {
      throw new TenantAccessError('DISCOUNT_EXCEEDS_GROSS', 'discount exceeds eligible amount');
    }
    return amount;
  }
  if (kind === 'percent') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 100) {
      throw new TenantAccessError('DISCOUNT_INVALID', 'percent must be an integer 1–100');
    }
    const amount = Math.floor((gross * value) / 100);
    if (amount <= 0) {
      throw new TenantAccessError('DISCOUNT_INVALID', 'percent discount rounds to zero');
    }
    if (amount > gross) {
      throw new TenantAccessError('DISCOUNT_EXCEEDS_GROSS', 'discount exceeds eligible amount');
    }
    return amount;
  }
  throw new TenantAccessError('DISCOUNT_INVALID', 'unsupported discount kind');
}

function isoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function requireIsoDate(value: string, field: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TenantAccessError('FEE_INVALID', `${field} must be YYYY-MM-DD`);
  }
  return value;
}

/** Server-only fee-staff skip. Never accept this from HTTP/JSON. */
export const FEE_INTERNAL_BYPASS = [
  'guardian_pin_checkout',
  'paystack_webhook',
  'bachs_webhook',
  'flutterwave_webhook',
  'stripe_webhook',
  'nomba_webhook',
] as const;
export type FeeInternalBypass = (typeof FEE_INTERNAL_BYPASS)[number];

export function feeInternalBypassOf(raw: unknown): FeeInternalBypass | false {
  return raw === 'guardian_pin_checkout' ||
    raw === 'paystack_webhook' ||
    raw === 'bachs_webhook' ||
    raw === 'flutterwave_webhook' ||
    raw === 'stripe_webhook' ||
    raw === 'nomba_webhook'
    ? raw
    : false;
}

async function requireFeeFinanceWrite(
  client: PoolClient,
  accountId: string,
  bypass: FeeInternalBypass | false = false,
): Promise<void> {
  await requireFeeInvoiceCreator(client, accountId, bypass);
}

async function requireFeePaymentWrite(
  client: PoolClient,
  accountId: string,
  bypass: FeeInternalBypass | false = false,
): Promise<void> {
  await requireFeePaymentRecorder(client, accountId, bypass);
}

export type FeeAccountStatus = 'fully_paid' | 'owing' | 'promised' | 'voided';
export type FeePaymentRiskValue = 'too_new' | 'low' | 'medium' | 'high' | 'critical';

export function feeAccountStatusOf(input: {
  status: InvoiceLifecycle;
  settlement: Settlement;
  promisedPayOn: string | null;
}): FeeAccountStatus {
  if (input.status === 'voided') return 'voided';
  if (input.settlement === 'paid') return 'fully_paid';
  if (input.promisedPayOn) return 'promised';
  return 'owing';
}

/** Detect bus/transport fee lines from schedule or invoice codes/descriptions. */
export function isSchoolTransportFeeLine(code: string, description: string): boolean {
  const hay = `${code} ${description}`.toLowerCase();
  return /\b(bus|transport|shuttle)\b/.test(hay);
}

export function suggestFeePaymentRiskFromAccounts(
  invoices: Array<{
    status: string;
    settlement: string;
    academicTermId: string;
    accountStatus?: string;
  }>,
): { value: FeePaymentRiskValue; label: string; detail: string } {
  const issued = invoices.filter((i) =>
    i.accountStatus ? i.accountStatus !== 'voided' : i.status === 'issued',
  );
  const terms = new Set(issued.map((i) => i.academicTermId));
  if (terms.size < 2) {
    return {
      value: 'too_new',
      label: 'Too new to say',
      detail: 'Fewer than two terms of fees so far',
    };
  }
  const critical = issued.some(
    (i) => (i.accountStatus === 'owing' || !i.accountStatus) && i.settlement === 'unpaid',
  );
  const open = issued.filter((i) => i.settlement !== 'paid');
  const ratio = open.length / Math.max(issued.length, 1);
  if (ratio === 0) {
    return { value: 'low', label: 'Low', detail: 'No outstanding issued invoices' };
  }
  if (ratio < 0.35) {
    return { value: 'medium', label: 'Medium', detail: 'Some outstanding fee balances' };
  }
  if (critical && ratio >= 0.6) {
    return { value: 'critical', label: 'Critical', detail: 'Heavy unpaid balances across terms' };
  }
  return { value: 'high', label: 'High', detail: 'Multiple outstanding fee balances' };
}

/**
 * Push bursary-owned transport opt-in + derived fee risk onto the student bio fields.
 * Transport comes from the latest issued invoice flag/lines; risk from account history.
 */
export async function syncStudentBursaryDerivedFields(
  client: PoolClient,
  studentId: string,
): Promise<void> {
  const inv = await client.query(
    `SELECT i.id, i.status, i.uses_school_transport, i.academic_term_id, i.issued_at,
            i.total_kobo, i.promised_pay_on
     FROM student_invoices i
     WHERE i.student_id = $1
     ORDER BY i.issued_at DESC NULLS LAST, i.invoice_number DESC`,
    [studentId],
  );
  let transportThisTerm: string | null = null;
  const riskInputs: Array<{
    status: string;
    settlement: string;
    academicTermId: string;
    accountStatus: string;
  }> = [];
  for (const row of inv.rows) {
    const invoiceId = String(row.id);
    const status = String(row.status) as InvoiceLifecycle;
    const allocated = await allocatedForInvoice(client, invoiceId);
    const total = Number(row.total_kobo);
    const settlement: Settlement =
      status === 'voided' ? 'unpaid' : settlementOf(total, allocated);
    const promisedPayOn = row.promised_pay_on ? isoDate(row.promised_pay_on as string) : null;
    const accountStatus = feeAccountStatusOf({ status, settlement, promisedPayOn });
    riskInputs.push({
      status,
      settlement,
      academicTermId: String(row.academic_term_id),
      accountStatus,
    });
  }
  const latestIssued = inv.rows.find((r) => String(r.status) === 'issued');
  if (latestIssued) {
    let uses = Boolean(latestIssued.uses_school_transport);
    if (!uses) {
      const lines = await client.query(
        `SELECT code, description FROM invoice_lines WHERE invoice_id = $1`,
        [String(latestIssued.id)],
      );
      uses = lines.rows.some((l) =>
        isSchoolTransportFeeLine(String(l.code), String(l.description)),
      );
    }
    transportThisTerm = uses ? 'Yes' : 'No';
  }
  const risk = suggestFeePaymentRiskFromAccounts(riskInputs);
  await client.query(
    `UPDATE student_profiles
     SET transport_this_term = $2,
         fee_payment_risk = $3,
         updated_at = now()
     WHERE id = $1`,
    [studentId, transportThisTerm, risk.value],
  );
}

export async function accountCanViewStudentFees(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<boolean> {
  if (await accountHasRole(client, accountId, 'school_admin')) return true;
  if (await accountHasRole(client, accountId, 'bursar')) return true;
  if (await accountHasRole(client, accountId, 'accounts')) return true;
  const parent = await client.query(
    `SELECT 1
     FROM guardians g
     JOIN student_guardian_links l ON l.guardian_id = g.id
     WHERE g.account_id = $1 AND l.student_id = $2
     LIMIT 1`,
    [accountId, studentId],
  );
  return Boolean(parent.rows[0]);
}

export async function accountCanEditStudentFees(
  client: PoolClient,
  accountId: string,
): Promise<boolean> {
  return (
    (await accountHasRole(client, accountId, 'school_admin')) ||
    (await accountHasRole(client, accountId, 'bursar')) ||
    (await accountHasRole(client, accountId, 'accounts'))
  );
}

async function allocateFinanceNumber(
  client: PoolClient,
  kind: 'invoice' | 'payment' | 'receipt' | 'refund',
  yearKey: string,
): Promise<string> {
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ($1, $2, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [kind, yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences
     SET next_value = next_value + 1
     WHERE kind = $1 AND year_key = $2
     RETURNING next_value - 1 AS n`,
    [kind, yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate identifier');
  const prefix =
    kind === 'invoice' ? 'INV' : kind === 'payment' ? 'PAY' : kind === 'receipt' ? 'RCP' : 'REF';
  return `${prefix}-${yearKey}-${String(n).padStart(4, '0')}`;
}

async function yearKey(client: PoolClient, academicYearId: string): Promise<string> {
  const year = await client.query(`SELECT starts_on FROM academic_years WHERE id = $1`, [
    academicYearId,
  ]);
  if (!year.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');
  return isoDate(year.rows[0].starts_on).slice(0, 4);
}

async function audit(
  client: PoolClient,
  accountId: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), accountId, action, entityType, entityId, summary],
  );
}

export interface FeeItem {
  id: string;
  code: string;
  description: string;
  quantity: number;
  unitPriceKobo: number;
  lineTotalKobo: number;
}

export interface FeeSchedule {
  id: string;
  name: string;
  academicYearId: string;
  academicTermId: string;
  classGroupId: string;
  className: string;
  yearName: string;
  termName: string;
  currency: string;
  dueOn: string;
  status: FeeScheduleStatus;
  items: FeeItem[];
}

export interface InvoiceLine {
  id: string;
  code: string;
  description: string;
  quantity: number;
  unitPriceKobo: number;
  lineTotalKobo: number;
}

export interface InvoiceDiscount {
  id: string;
  kind: DiscountKind;
  basisValue: number;
  amountKobo: number;
  reason: string;
  appliedAt: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  studentId: string;
  enrolmentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  classGroupId: string;
  academicYearId: string;
  academicTermId: string;
  feeScheduleId: string;
  currency: string;
  dueOn: string;
  grossKobo: number;
  discountKobo: number;
  totalKobo: number;
  allocatedKobo: number;
  refundedKobo: number;
  outstandingKobo: number;
  status: InvoiceLifecycle;
  settlement: Settlement;
  accountStatus: FeeAccountStatus;
  usesSchoolTransport: boolean;
  promisedPayOn: string | null;
  promisedNote: string | null;
  issuedAt: string;
  voidedAt: string | null;
  voidReason: string | null;
  lines: InvoiceLine[];
  discount: InvoiceDiscount | null;
}

export interface PaymentRefund {
  id: string;
  refundNumber: string;
  paymentId: string;
  invoiceId: string;
  amountKobo: number;
  currency: string;
  reason: string;
  confirmation: 'staff_recorded';
  status: 'recorded';
  recordedAt: string;
}

export interface PaymentRecord {
  id: string;
  paymentNumber: string;
  studentId: string;
  amountKobo: number;
  currency: string;
  method: PaymentMethod | 'paystack';
  paidOn: string;
  referenceText: string | null;
  confirmation: 'staff_recorded' | 'gateway_confirmed';
  status: PaymentStatus;
  recordedAt: string;
  reversedAt: string | null;
  reverseReason: string | null;
  refundedKobo: number;
  refundableKobo: number;
  allocations: Array<{ invoiceId: string; invoiceNumber: string; amountKobo: number }>;
  refunds: PaymentRefund[];
  receipt: { id: string; receiptNumber: string; issuedAt: string } | null;
}

function mapItem(r: Record<string, unknown>): FeeItem {
  const qty = Number(r.quantity);
  const unit = Number(r.unit_price_kobo);
  return {
    id: String(r.id),
    code: String(r.code),
    description: String(r.description),
    quantity: qty,
    unitPriceKobo: unit,
    lineTotalKobo: qty * unit,
  };
}

async function loadItems(client: PoolClient, scheduleId: string): Promise<FeeItem[]> {
  const rows = await client.query(
    `SELECT id, code, description, quantity, unit_price_kobo
     FROM fee_items WHERE fee_schedule_id = $1 ORDER BY code`,
    [scheduleId],
  );
  return rows.rows.map((r) => mapItem(r as Record<string, unknown>));
}

function mapSchedule(r: Record<string, unknown>, items: FeeItem[]): FeeSchedule {
  return {
    id: String(r.id),
    name: String(r.name),
    academicYearId: String(r.academic_year_id),
    academicTermId: String(r.academic_term_id),
    classGroupId: String(r.class_group_id),
    className: String(r.class_name),
    yearName: String(r.year_name),
    termName: String(r.term_name),
    currency: String(r.currency),
    dueOn: isoDate(r.due_on as string),
    status: r.status as FeeScheduleStatus,
    items,
  };
}

const SCHEDULE_SELECT = `
  SELECT s.id, s.name, s.academic_year_id, s.academic_term_id, s.class_group_id,
         s.currency, s.due_on, s.status,
         c.name AS class_name, y.name AS year_name, t.name AS term_name
  FROM fee_schedules s
  JOIN class_groups c ON c.id = s.class_group_id
  JOIN academic_years y ON y.id = s.academic_year_id
  JOIN academic_terms t ON t.id = s.academic_term_id
`;

async function scheduleIssuedCount(client: PoolClient, scheduleId: string): Promise<number> {
  const r = await client.query<{ c: number }>(
    `SELECT count(*)::int AS c FROM student_invoices WHERE fee_schedule_id = $1 AND status = 'issued'`,
    [scheduleId],
  );
  return r.rows[0]?.c ?? 0;
}

export async function listFeeSchedules(
  client: PoolClient,
  accountId: string,
): Promise<FeeSchedule[]> {
  await requireFeeStaffBrowse(client, accountId);
  const rows = await client.query(`${SCHEDULE_SELECT} ORDER BY s.created_at DESC`);
  const out: FeeSchedule[] = [];
  for (const row of rows.rows) {
    out.push(mapSchedule(row as Record<string, unknown>, await loadItems(client, String(row.id))));
  }
  return out;
}

export async function getFeeSchedule(
  client: PoolClient,
  accountId: string,
  scheduleId: string,
  trustedInternal: FeeInternalBypass | false = false,
): Promise<FeeSchedule> {
  const bypass = feeInternalBypassOf(trustedInternal);
  if (!bypass) await requireFeeStaffBrowse(client, accountId);
  const row = await client.query(`${SCHEDULE_SELECT} WHERE s.id = $1`, [scheduleId]);
  if (!row.rows[0]) throw new TenantAccessError('FEE_NOT_FOUND', 'fee schedule not found');
  return mapSchedule(row.rows[0] as Record<string, unknown>, await loadItems(client, scheduleId));
}

async function replaceItems(
  client: PoolClient,
  scheduleId: string,
  items: Array<{ code: string; description: string; quantity: number; unitPriceKobo: number }>,
): Promise<void> {
  if (items.length < 1 || items.length > 50) {
    throw new TenantAccessError('FEE_INVALID', 'at least one fee item is required');
  }
  await client.query(`DELETE FROM fee_items WHERE fee_schedule_id = $1`, [scheduleId]);
  const codes = new Set<string>();
  for (const item of items) {
    const code = item.code.trim().toUpperCase();
    const description = item.description.trim();
    if (!code || code.length > 40) throw new TenantAccessError('FEE_INVALID', 'item code required');
    if (codes.has(code)) throw new TenantAccessError('FEE_INVALID', 'duplicate item code');
    codes.add(code);
    if (!description) throw new TenantAccessError('FEE_INVALID', 'item description required');
    const qty = item.quantity;
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
      throw new TenantAccessError('FEE_INVALID', 'quantity must be a positive integer');
    }
    const unit = asKobo(item.unitPriceKobo, 'unitPriceKobo');
    await client.query(
      `INSERT INTO fee_items (id, fee_schedule_id, code, description, quantity, unit_price_kobo)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [newId(), scheduleId, code, description, qty, unit],
    );
  }
}

export async function createFeeSchedule(
  client: PoolClient,
  accountId: string,
  input: {
    name: string;
    academicYearId: string;
    academicTermId: string;
    classGroupId: string;
    dueOn: string;
    items: Array<{ code: string; description: string; quantity: number; unitPriceKobo: number }>;
    trustedInternal?: FeeInternalBypass;
  },
): Promise<FeeSchedule> {
  await requireFeeFinanceWrite(client, accountId, feeInternalBypassOf(input.trustedInternal));
  const name = input.name.trim();
  if (!name || name.length > 160) throw new TenantAccessError('FEE_INVALID', 'name required');
  const dueOn = requireIsoDate(input.dueOn, 'dueOn');
  const klass = await client.query(`SELECT id, academic_year_id FROM class_groups WHERE id = $1`, [
    input.classGroupId,
  ]);
  if (!klass.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found');
  if (klass.rows[0].academic_year_id !== input.academicYearId) {
    throw new TenantAccessError('FEE_INVALID', 'class does not belong to the academic year');
  }
  const term = await getAcademicTerm(client, input.academicTermId);
  if (term.academicYearId !== input.academicYearId) {
    throw new TenantAccessError('FEE_INVALID', 'term is not in the academic year');
  }
  if (dueOn < term.startsOn || dueOn > term.endsOn) {
    throw new TenantAccessError('FEE_INVALID', 'dueOn must fall within the term');
  }
  const id = newId();
  await client.query('BEGIN');
  try {
    await client.query(
      `INSERT INTO fee_schedules (
         id, name, academic_year_id, academic_term_id, class_group_id, currency, due_on, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8)`,
      [
        id,
        name,
        input.academicYearId,
        input.academicTermId,
        input.classGroupId,
        FEE_CURRENCY,
        dueOn,
        accountId,
      ],
    );
    await replaceItems(client, id, input.items);
    await audit(client, accountId, 'fee.schedule.create', 'fee_schedule', id, name);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return getFeeSchedule(client, accountId, id, feeInternalBypassOf(input.trustedInternal));
}

export async function updateFeeSchedule(
  client: PoolClient,
  accountId: string,
  scheduleId: string,
  input: {
    name?: string;
    dueOn?: string;
    items?: Array<{ code: string; description: string; quantity: number; unitPriceKobo: number }>;
  },
): Promise<FeeSchedule> {
  await requireFeeFinanceWrite(client, accountId);
  const existing = await getFeeSchedule(client, accountId, scheduleId);
  if (existing.status === 'inactive') {
    throw new TenantAccessError('FEE_STATUS_INVALID', 'inactive schedules cannot be edited');
  }
  if ((await scheduleIssuedCount(client, scheduleId)) > 0) {
    throw new TenantAccessError(
      'FEE_IN_USE',
      'fee schedule items cannot change after invoices are issued',
    );
  }
  const name = input.name?.trim() ?? existing.name;
  const dueOn = input.dueOn ? requireIsoDate(input.dueOn, 'dueOn') : existing.dueOn;
  await client.query('BEGIN');
  try {
    await client.query(
      `UPDATE fee_schedules SET name = $2, due_on = $3::date, updated_at = now() WHERE id = $1`,
      [scheduleId, name, dueOn],
    );
    if (input.items) await replaceItems(client, scheduleId, input.items);
    await audit(client, accountId, 'fee.schedule.update', 'fee_schedule', scheduleId, name);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return getFeeSchedule(client, accountId, scheduleId);
}

export async function setFeeScheduleStatus(
  client: PoolClient,
  accountId: string,
  scheduleId: string,
  status: 'active' | 'inactive',
  trustedInternal: FeeInternalBypass | false = false,
): Promise<FeeSchedule> {
  const bypass = feeInternalBypassOf(trustedInternal);
  await requireFeeFinanceWrite(client, accountId, bypass);
  const existing = await getFeeSchedule(client, accountId, scheduleId, bypass);
  if (status === 'active') {
    if (existing.status === 'inactive') {
      throw new TenantAccessError('FEE_STATUS_INVALID', 'inactive schedules cannot be reactivated');
    }
    if (existing.items.length === 0) {
      throw new TenantAccessError('FEE_INVALID', 'cannot activate a schedule with no items');
    }
  }
  if (status === 'inactive' && existing.status !== 'active') {
    throw new TenantAccessError('FEE_STATUS_INVALID', 'only active schedules can be deactivated');
  }
  if (status === 'active' && existing.status === 'active') {
    return existing;
  }
  await client.query(`UPDATE fee_schedules SET status = $2, updated_at = now() WHERE id = $1`, [
    scheduleId,
    status,
  ]);
  await audit(client, accountId, `fee.schedule.${status}`, 'fee_schedule', scheduleId, status);
  return getFeeSchedule(client, accountId, scheduleId, bypass);
}

/** Gross posted allocations for an invoice (ignores refunds). */
async function postedAllocatedForInvoice(client: PoolClient, invoiceId: string): Promise<number> {
  const r = await client.query<{ n: string }>(
    `SELECT COALESCE(SUM(a.amount_kobo), 0)::bigint AS n
     FROM payment_allocations a
     JOIN fee_payments p ON p.id = a.payment_id
     WHERE a.invoice_id = $1 AND p.status = 'posted'`,
    [invoiceId],
  );
  return Number(r.rows[0]?.n ?? 0);
}

/** Recorded refunds against posted payments for an invoice. */
async function refundedForInvoice(client: PoolClient, invoiceId: string): Promise<number> {
  const r = await client.query<{ n: string }>(
    `SELECT COALESCE(SUM(r.amount_kobo), 0)::bigint AS n
     FROM payment_refunds r
     JOIN fee_payments p ON p.id = r.payment_id
     WHERE r.invoice_id = $1 AND r.status = 'recorded' AND p.status = 'posted'`,
    [invoiceId],
  );
  return Number(r.rows[0]?.n ?? 0);
}

/** Net allocated = posted allocations − recorded refunds on posted payments. */
async function allocatedForInvoice(client: PoolClient, invoiceId: string): Promise<number> {
  const posted = await postedAllocatedForInvoice(client, invoiceId);
  const refunded = await refundedForInvoice(client, invoiceId);
  return Math.max(0, posted - refunded);
}

async function mapInvoice(
  client: PoolClient,
  r: Record<string, unknown>,
  withLines: boolean,
): Promise<Invoice> {
  const id = String(r.id);
  const gross = Number(r.gross_kobo ?? r.total_kobo);
  const discount = Number(r.discount_kobo ?? 0);
  const total = Number(r.total_kobo);
  const allocated = await allocatedForInvoice(client, id);
  const refunded = await refundedForInvoice(client, id);
  const status = r.status as InvoiceLifecycle;
  const lines = withLines
    ? (
        await client.query(
          `SELECT id, code, description, quantity, unit_price_kobo, line_total_kobo
           FROM invoice_lines WHERE invoice_id = $1 ORDER BY code`,
          [id],
        )
      ).rows.map((line) => ({
        id: String(line.id),
        code: String(line.code),
        description: String(line.description),
        quantity: Number(line.quantity),
        unitPriceKobo: Number(line.unit_price_kobo),
        lineTotalKobo: Number(line.line_total_kobo),
      }))
    : [];
  let discountRow: InvoiceDiscount | null = null;
  if (withLines) {
    const d = await client.query(
      `SELECT id, kind, basis_value, amount_kobo, reason, applied_at
       FROM invoice_discounts WHERE invoice_id = $1`,
      [id],
    );
    if (d.rows[0]) {
      discountRow = {
        id: String(d.rows[0].id),
        kind: d.rows[0].kind as DiscountKind,
        basisValue: Number(d.rows[0].basis_value),
        amountKobo: Number(d.rows[0].amount_kobo),
        reason: String(d.rows[0].reason),
        appliedAt: new Date(d.rows[0].applied_at as string).toISOString(),
      };
    }
  }
  const settlement: Settlement =
    status === 'voided' ? 'unpaid' : settlementOf(total, allocated);
  const promisedPayOn = r.promised_pay_on ? isoDate(r.promised_pay_on as string) : null;
  const usesFromFlag = Boolean(r.uses_school_transport);
  const usesFromLines = lines.some((l) => isSchoolTransportFeeLine(l.code, l.description));
  return {
    id,
    invoiceNumber: String(r.invoice_number),
    studentId: String(r.student_id),
    enrolmentId: String(r.enrolment_id),
    admissionNumber: String(r.admission_number),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    classGroupId: String(r.class_group_id),
    academicYearId: String(r.academic_year_id),
    academicTermId: String(r.academic_term_id),
    feeScheduleId: String(r.fee_schedule_id),
    currency: String(r.currency),
    dueOn: isoDate(r.due_on as string),
    grossKobo: gross,
    discountKobo: discount,
    totalKobo: total,
    allocatedKobo: allocated,
    refundedKobo: refunded,
    outstandingKobo: status === 'voided' ? 0 : Math.max(0, total - allocated),
    status,
    settlement,
    accountStatus: feeAccountStatusOf({ status, settlement, promisedPayOn }),
    usesSchoolTransport: usesFromFlag || usesFromLines,
    promisedPayOn,
    promisedNote: r.promised_note ? String(r.promised_note) : null,
    issuedAt: new Date(r.issued_at as string).toISOString(),
    voidedAt: r.voided_at ? new Date(r.voided_at as string).toISOString() : null,
    voidReason: r.void_reason ? String(r.void_reason) : null,
    lines,
    discount: discountRow,
  };
}

const INVOICE_SELECT = `
  SELECT i.*, sp.admission_number, sp.given_name, sp.family_name
  FROM student_invoices i
  JOIN student_profiles sp ON sp.id = i.student_id
`;

export async function listInvoices(
  client: PoolClient,
  accountId: string,
  filter?: {
    studentId?: string;
    feeScheduleId?: string;
    academicTermId?: string;
    classGroupId?: string;
  },
): Promise<Invoice[]> {
  if (filter?.studentId) {
    if (!(await accountCanViewStudentFees(client, accountId, filter.studentId))) {
      throw new TenantAccessError('FEE_VIEW_DENIED', 'Not allowed to view fees for this student');
    }
  } else {
    await requireFeeStaffBrowse(client, accountId);
  }
  const params: string[] = [];
  const where: string[] = [];
  if (filter?.studentId) {
    params.push(filter.studentId);
    where.push(`i.student_id = $${params.length}`);
  }
  if (filter?.feeScheduleId) {
    params.push(filter.feeScheduleId);
    where.push(`i.fee_schedule_id = $${params.length}`);
  }
  if (filter?.academicTermId) {
    params.push(filter.academicTermId);
    where.push(`i.academic_term_id = $${params.length}`);
  }
  if (filter?.classGroupId) {
    params.push(filter.classGroupId);
    where.push(`i.class_group_id = $${params.length}`);
  }
  const sql = `${INVOICE_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY i.issued_at DESC`;
  const rows = await client.query(sql, params);
  const out: Invoice[] = [];
  for (const row of rows.rows) {
    out.push(await mapInvoice(client, row as Record<string, unknown>, false));
  }
  return out;
}

export async function getInvoice(
  client: PoolClient,
  accountId: string,
  invoiceId: string,
  trustedInternal: FeeInternalBypass | false = false,
): Promise<Invoice> {
  const bypass = feeInternalBypassOf(trustedInternal);
  if (!bypass) await requireFeeStaffBrowse(client, accountId);
  const row = await client.query(`${INVOICE_SELECT} WHERE i.id = $1`, [invoiceId]);
  if (!row.rows[0]) throw new TenantAccessError('INVOICE_NOT_FOUND', 'invoice not found');
  return mapInvoice(client, row.rows[0] as Record<string, unknown>, true);
}

export interface InvoiceGenerateOutcome {
  studentId: string;
  status: 'created' | 'skipped_duplicate' | 'ineligible';
  invoiceId?: string;
}

export type InvoiceDiscountInput = {
  studentId: string;
  kind: DiscountKind;
  value: number;
  reason: string;
};

export async function generateInvoices(
  client: PoolClient,
  accountId: string,
  input: {
    feeScheduleId: string;
    studentIds?: string[];
    discounts?: InvoiceDiscountInput[];
    trustedInternal?: FeeInternalBypass;
  },
): Promise<{ invoices: Invoice[]; outcomes: InvoiceGenerateOutcome[] }> {
  const bypass = feeInternalBypassOf(input.trustedInternal);
  await requireFeeFinanceWrite(client, accountId, bypass);
  const schedule = await getFeeSchedule(
    client,
    accountId,
    input.feeScheduleId,
    bypass,
  );
  if (schedule.status !== 'active') {
    throw new TenantAccessError('FEE_STATUS_INVALID', 'only active schedules can be invoiced');
  }
  if (schedule.items.length === 0) {
    throw new TenantAccessError('FEE_INVALID', 'schedule has no items');
  }
  const gross = schedule.items.reduce((sum, item) => sum + item.lineTotalKobo, 0);
  const discountByStudent = new Map<string, InvoiceDiscountInput>();
  for (const d of input.discounts ?? []) {
    if (discountByStudent.has(d.studentId)) {
      throw new TenantAccessError(
        'DISCOUNT_DUPLICATE',
        'only one discount may be applied per student invoice (no stacking)',
      );
    }
    const reason = d.reason.trim();
    if (reason.length < 3) {
      throw new TenantAccessError('DISCOUNT_REASON_REQUIRED', 'discount reason required');
    }
    // Validate calculation before lock; rejects invalid percent/fixed.
    computeDiscountKobo(gross, d.kind, d.value);
    discountByStudent.set(d.studentId, { ...d, reason });
  }
  if (discountByStudent.size > 0 && input.studentIds) {
    for (const studentId of discountByStudent.keys()) {
      if (!input.studentIds.includes(studentId)) {
        throw new TenantAccessError(
          'DISCOUNT_TARGET_INVALID',
          'discount student must be included in studentIds',
        );
      }
    }
  }
  const yk = await yearKey(client, schedule.academicYearId);
  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `fee-invoice:${schedule.id}`,
    ]);
    const roster = await client.query(
      `SELECT e.id AS enrolment_id, e.student_id, e.status AS enrolment_status,
              sp.status AS student_status
       FROM student_enrolments e
       JOIN student_profiles sp ON sp.id = e.student_id
       WHERE e.class_group_id = $1 AND e.academic_year_id = $2`,
      [schedule.classGroupId, schedule.academicYearId],
    );
    const requested = input.studentIds ? new Set(input.studentIds) : null;
    const outcomes: InvoiceGenerateOutcome[] = [];
    const createdIds: string[] = [];
    for (const row of roster.rows) {
      const studentId = String(row.student_id);
      if (requested && !requested.has(studentId)) continue;
      const eligible = row.enrolment_status === 'enrolled' && row.student_status === 'active';
      if (!eligible) {
        if (requested?.has(studentId)) {
          throw new TenantAccessError(
            'INVOICE_INELIGIBLE',
            'student is not enrolled in this class',
          );
        }
        continue;
      }
      const existing = await client.query(
        `SELECT id FROM student_invoices
         WHERE student_id = $1 AND fee_schedule_id = $2 AND status = 'issued'`,
        [studentId, schedule.id],
      );
      if (existing.rows[0]) {
        outcomes.push({
          studentId,
          status: 'skipped_duplicate',
          invoiceId: String(existing.rows[0].id),
        });
        continue;
      }
      const disc = discountByStudent.get(studentId);
      const discountKobo = disc ? computeDiscountKobo(gross, disc.kind, disc.value) : 0;
      const total = gross - discountKobo;
      const invoiceId = newId();
      const invoiceNumber = await allocateFinanceNumber(client, 'invoice', yk);
      const usesSchoolTransport = schedule.items.some((item) =>
        isSchoolTransportFeeLine(item.code, item.description),
      );
      await client.query(
        `INSERT INTO student_invoices (
           id, invoice_number, student_id, enrolment_id, class_group_id,
           academic_year_id, academic_term_id, fee_schedule_id, currency, due_on,
           gross_kobo, discount_kobo, total_kobo, issued_by, uses_school_transport
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11,$12,$13,$14,$15)`,
        [
          invoiceId,
          invoiceNumber,
          studentId,
          row.enrolment_id,
          schedule.classGroupId,
          schedule.academicYearId,
          schedule.academicTermId,
          schedule.id,
          FEE_CURRENCY,
          schedule.dueOn,
          gross,
          discountKobo,
          total,
          accountId,
          usesSchoolTransport,
        ],
      );
      for (const item of schedule.items) {
        await client.query(
          `INSERT INTO invoice_lines (
             id, invoice_id, fee_item_id, code, description, quantity, unit_price_kobo, line_total_kobo
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            newId(),
            invoiceId,
            item.id,
            item.code,
            item.description,
            item.quantity,
            item.unitPriceKobo,
            item.lineTotalKobo,
          ],
        );
      }
      if (disc && discountKobo > 0) {
        await client.query(
          `INSERT INTO invoice_discounts (
             id, invoice_id, kind, basis_value, amount_kobo, reason, applied_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [newId(), invoiceId, disc.kind, disc.value, discountKobo, disc.reason, accountId],
        );
        await audit(
          client,
          accountId,
          'fee.discount.apply',
          'student_invoice',
          invoiceId,
          `${disc.kind}:${discountKobo}`,
        );
      }
      createdIds.push(invoiceId);
      outcomes.push({ studentId, status: 'created', invoiceId });
    }
    if (requested) {
      for (const studentId of requested) {
        if (!outcomes.some((o) => o.studentId === studentId)) {
          throw new TenantAccessError(
            'INVOICE_INELIGIBLE',
            'student is not enrolled in this class',
          );
        }
      }
    }
    for (const studentId of discountByStudent.keys()) {
      const outcome = outcomes.find((o) => o.studentId === studentId);
      if (!outcome || outcome.status !== 'created') {
        throw new TenantAccessError(
          'DISCOUNT_TARGET_INVALID',
          'discount requires a newly created invoice for that student',
        );
      }
    }
    await audit(
      client,
      accountId,
      'fee.invoice.issue',
      'fee_schedule',
      schedule.id,
      `issued ${createdIds.length}`,
    );
    const syncedStudents = new Set<string>();
    for (const outcome of outcomes) {
      if (outcome.status === 'created' && !syncedStudents.has(outcome.studentId)) {
        await syncStudentBursaryDerivedFields(client, outcome.studentId);
        syncedStudents.add(outcome.studentId);
      }
    }
    const { journalInvoiceIssue } = await import('./journals.js');
    for (const id of createdIds) {
      const issued = await client.query(
        `SELECT invoice_number, due_on, issued_at, gross_kobo, discount_kobo, total_kobo
         FROM student_invoices WHERE id = $1`,
        [id],
      );
      const row = issued.rows[0];
      if (!row) continue;
      const occurred = isoDate((row.issued_at as Date | string | null) ?? (row.due_on as Date | string));
      await journalInvoiceIssue(client, accountId, {
        invoiceId: id,
        invoiceNumber: String(row.invoice_number),
        occurredOn: occurred,
        grossKobo: Number(row.gross_kobo),
        discountKobo: Number(row.discount_kobo),
        totalKobo: Number(row.total_kobo),
      });
    }
    await client.query('COMMIT');
    const invoices: Invoice[] = [];
    for (const id of createdIds) {
      invoices.push(await getInvoice(client, accountId, id, bypass));
    }
    return { invoices, outcomes };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function voidInvoice(
  client: PoolClient,
  accountId: string,
  invoiceId: string,
  reason: string,
): Promise<Invoice> {
  await requireSchoolAdminFeeVoid(client, accountId);
  const trimmed = reason.trim();
  if (trimmed.length < 3)
    throw new TenantAccessError('INVOICE_REASON_REQUIRED', 'void reason required');
  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [invoiceId]);
    const current = await client.query(`SELECT * FROM student_invoices WHERE id = $1 FOR UPDATE`, [
      invoiceId,
    ]);
    if (!current.rows[0]) throw new TenantAccessError('INVOICE_NOT_FOUND', 'invoice not found');
    if (current.rows[0].status === 'voided') {
      throw new TenantAccessError('INVOICE_STATUS_INVALID', 'invoice is already voided');
    }
    const allocated = await allocatedForInvoice(client, invoiceId);
    if (allocated > 0) {
      throw new TenantAccessError(
        'INVOICE_HAS_PAYMENTS',
        'reverse posted allocations before voiding',
      );
    }
    await client.query(
      `UPDATE student_invoices
       SET status = 'voided', voided_at = now(), voided_by = $2, void_reason = $3
       WHERE id = $1`,
      [invoiceId, accountId, trimmed],
    );
    await audit(client, accountId, 'fee.invoice.void', 'student_invoice', invoiceId, trimmed);
    await syncStudentBursaryDerivedFields(client, String(current.rows[0].student_id));
    const { journalInvoiceVoid } = await import('./journals.js');
    await journalInvoiceVoid(client, accountId, {
      invoiceId,
      invoiceNumber: String(current.rows[0].invoice_number),
      occurredOn: isoDate(new Date()),
      grossKobo: Number(current.rows[0].gross_kobo),
      discountKobo: Number(current.rows[0].discount_kobo),
      totalKobo: Number(current.rows[0].total_kobo),
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return getInvoice(client, accountId, invoiceId);
}

async function mapPayment(client: PoolClient, r: Record<string, unknown>): Promise<PaymentRecord> {
  const id = String(r.id);
  const status = r.status as PaymentStatus;
  const amount = Number(r.amount_kobo);
  const alloc = await client.query(
    `SELECT a.invoice_id, a.amount_kobo, i.invoice_number
     FROM payment_allocations a
     JOIN student_invoices i ON i.id = a.invoice_id
     WHERE a.payment_id = $1`,
    [id],
  );
  const refundRows = await client.query(
    `SELECT id, refund_number, payment_id, invoice_id, amount_kobo, currency, reason,
            confirmation, status, recorded_at
     FROM payment_refunds WHERE payment_id = $1 ORDER BY recorded_at ASC`,
    [id],
  );
  const refunds: PaymentRefund[] = refundRows.rows.map((row) => ({
    id: String(row.id),
    refundNumber: String(row.refund_number),
    paymentId: String(row.payment_id),
    invoiceId: String(row.invoice_id),
    amountKobo: Number(row.amount_kobo),
    currency: String(row.currency),
    reason: String(row.reason),
    confirmation: 'staff_recorded',
    status: 'recorded',
    recordedAt: new Date(row.recorded_at as string).toISOString(),
  }));
  const refundedKobo = refunds.reduce((s, x) => s + x.amountKobo, 0);
  const receipt = await client.query(
    `SELECT id, receipt_number, issued_at FROM payment_receipts WHERE payment_id = $1`,
    [id],
  );
  return {
    id,
    paymentNumber: String(r.payment_number),
    studentId: String(r.student_id),
    amountKobo: amount,
    currency: String(r.currency),
    method: r.method as PaymentMethod | 'paystack',
    paidOn: isoDate(r.paid_on as string),
    referenceText: r.reference_text ? String(r.reference_text) : null,
    confirmation: r.confirmation === 'gateway_confirmed' ? 'gateway_confirmed' : 'staff_recorded',
    status,
    recordedAt: new Date(r.recorded_at as string).toISOString(),
    reversedAt: r.reversed_at ? new Date(r.reversed_at as string).toISOString() : null,
    reverseReason: r.reverse_reason ? String(r.reverse_reason) : null,
    refundedKobo,
    refundableKobo: status === 'posted' ? Math.max(0, amount - refundedKobo) : 0,
    allocations: alloc.rows.map((a) => ({
      invoiceId: String(a.invoice_id),
      invoiceNumber: String(a.invoice_number),
      amountKobo: Number(a.amount_kobo),
    })),
    refunds,
    receipt: receipt.rows[0]
      ? {
          id: String(receipt.rows[0].id),
          receiptNumber: String(receipt.rows[0].receipt_number),
          issuedAt: new Date(receipt.rows[0].issued_at as string).toISOString(),
        }
      : null,
  };
}

export async function getPayment(
  client: PoolClient,
  accountId: string,
  paymentId: string,
  trustedInternal: FeeInternalBypass | false = false,
): Promise<PaymentRecord> {
  const bypass = feeInternalBypassOf(trustedInternal);
  if (!bypass) await requireFeeStaffBrowse(client, accountId);
  const row = await client.query(`SELECT * FROM fee_payments WHERE id = $1`, [paymentId]);
  if (!row.rows[0]) throw new TenantAccessError('PAYMENT_NOT_FOUND', 'payment not found');
  return mapPayment(client, row.rows[0] as Record<string, unknown>);
}

function nairaLine(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}NGN ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Printable staff-recorded receipt. Not bank proof. Uses the shared school PDF layout. */
export async function downloadPaymentReceiptPdf(
  client: PoolClient,
  accountId: string,
  paymentId: string,
): Promise<{ bytes: Buffer; filename: string; contentType: string }> {
  await requireFeeStaffBrowse(client, accountId);
  const payment = await getPayment(client, accountId, paymentId);
  if (payment.status !== 'posted' || !payment.receipt) {
    throw new TenantAccessError('RECEIPT_UNAVAILABLE', 'no posted receipt for this payment');
  }
  const pupil = await client.query(
    `SELECT given_name, family_name, admission_number FROM student_profiles WHERE id = $1`,
    [payment.studentId],
  );
  const given = pupil.rows[0] ? String(pupil.rows[0].given_name) : '';
  const family = pupil.rows[0] ? String(pupil.rows[0].family_name) : '';
  const admission = pupil.rows[0] ? String(pupil.rows[0].admission_number) : '';
  const profile = await getSchoolProfile(client);
  const { payrollPayslipPdfBytes } = await import('./payroll.js');
  const bytes = payrollPayslipPdfBytes({
    title: payment.receipt.receiptNumber,
    banner: 'SCHOOL FEE RECEIPT',
    schoolName: profile?.displayName ?? 'School',
    schoolMotto: profile?.motto ?? null,
    staffName: `${given} ${family}`.trim() || 'Student',
    staffNumber: admission || '—',
    periodName: `Paid ${payment.paidOn}`,
    periodRange: payment.method,
    items: [
      { label: 'Amount received', amount: nairaLine(payment.amountKobo), emphasis: true },
      ...payment.allocations.map((a) => ({
        label: `Invoice ${a.invoiceNumber}`,
        amount: nairaLine(a.amountKobo),
      })),
    ],
    notes: 'Staff-recorded receipt. Not a bank statement or live Paystack confirmation.',
  });
  return {
    bytes,
    filename: `${payment.receipt.receiptNumber}.pdf`,
    contentType: 'application/pdf',
  };
}

export async function listPayments(
  client: PoolClient,
  accountId: string,
  filter?: { studentId?: string; invoiceId?: string },
): Promise<PaymentRecord[]> {
  if (filter?.studentId) {
    if (!(await accountCanViewStudentFees(client, accountId, filter.studentId))) {
      throw new TenantAccessError('FEE_VIEW_DENIED', 'Not allowed to view fees for this student');
    }
  } else {
    await requireFeeStaffBrowse(client, accountId);
  }
  const params: string[] = [];
  let sql = `SELECT DISTINCT p.* FROM fee_payments p`;
  const where: string[] = [];
  if (filter?.invoiceId) {
    sql += ` JOIN payment_allocations a ON a.payment_id = p.id`;
    params.push(filter.invoiceId);
    where.push(`a.invoice_id = $${params.length}`);
  }
  if (filter?.studentId) {
    params.push(filter.studentId);
    where.push(`p.student_id = $${params.length}`);
  }
  if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
  sql += ` ORDER BY p.recorded_at DESC`;
  const rows = await client.query(sql, params);
  const out: PaymentRecord[] = [];
  for (const row of rows.rows) out.push(await mapPayment(client, row as Record<string, unknown>));
  return out;
}

export async function recordManualPayment(
  client: PoolClient,
  accountId: string,
  input: {
    studentId: string;
    amountKobo: number;
    method: PaymentMethod;
    paidOn: string;
    referenceText?: string | null;
    idempotencyKey: string;
    allocations: Array<{ invoiceId: string; amountKobo: number }>;
  },
): Promise<PaymentRecord> {
  await requireFeePaymentWrite(client, accountId);
  const amount = asKobo(input.amountKobo, 'amountKobo');
  if (amount <= 0) throw new TenantAccessError('MONEY_INVALID', 'amount must be positive');
  if (!PAYMENT_METHODS.includes(input.method)) {
    throw new TenantAccessError('PAYMENT_INVALID', 'unsupported payment method');
  }
  const paidOn = requireIsoDate(input.paidOn, 'paidOn');
  const key = input.idempotencyKey.trim();
  if (key.length < 8 || key.length > 80) {
    throw new TenantAccessError('PAYMENT_INVALID', 'idempotencyKey required');
  }
  if (!input.allocations.length) {
    throw new TenantAccessError('PAYMENT_INVALID', 'at least one allocation is required');
  }
  const allocSum = input.allocations.reduce((s, a) => s + asKobo(a.amountKobo, 'allocation'), 0);
  if (allocSum !== amount) {
    throw new TenantAccessError(
      'PAYMENT_ALLOCATION_MISMATCH',
      'allocations must equal payment amount',
    );
  }
  const student = await client.query(`SELECT id, status FROM student_profiles WHERE id = $1`, [
    input.studentId,
  ]);
  if (!student.rows[0]) throw new TenantAccessError('STUDENT_NOT_FOUND', 'student not found');

  await client.query('BEGIN');
  try {
    const replay = await client.query(`SELECT id FROM fee_payments WHERE idempotency_key = $1`, [
      key,
    ]);
    if (replay.rows[0]) {
      await client.query('COMMIT');
      return getPayment(client, accountId, String(replay.rows[0].id));
    }
    const invoiceIds = [...new Set(input.allocations.map((a) => a.invoiceId))];
    invoiceIds.sort();
    for (const invoiceId of invoiceIds) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`fee-pay:${invoiceId}`]);
    }
    let yk = '';
    for (const alloc of input.allocations) {
      const inv = await client.query(
        `SELECT id, student_id, status, total_kobo, currency, academic_year_id
         FROM student_invoices WHERE id = $1 FOR UPDATE`,
        [alloc.invoiceId],
      );
      if (!inv.rows[0]) throw new TenantAccessError('INVOICE_NOT_FOUND', 'invoice not found');
      if (inv.rows[0].student_id !== input.studentId) {
        throw new TenantAccessError(
          'PAYMENT_STUDENT_MISMATCH',
          'invoice belongs to another student',
        );
      }
      if (inv.rows[0].status !== 'issued') {
        throw new TenantAccessError(
          'INVOICE_STATUS_INVALID',
          'cannot allocate to a voided invoice',
        );
      }
      if (inv.rows[0].currency !== FEE_CURRENCY) {
        throw new TenantAccessError('CURRENCY_MISMATCH', 'currency mismatch');
      }
      const allocated = await allocatedForInvoice(client, alloc.invoiceId);
      const next = allocated + asKobo(alloc.amountKobo, 'allocation');
      if (next > Number(inv.rows[0].total_kobo)) {
        throw new TenantAccessError(
          'PAYMENT_OVER_ALLOCATION',
          'allocation exceeds outstanding balance',
        );
      }
      if (!yk) yk = await yearKey(client, String(inv.rows[0].academic_year_id));
    }
    const paymentId = newId();
    const paymentNumber = await allocateFinanceNumber(client, 'payment', yk);
    await client.query(
      `INSERT INTO fee_payments (
         id, payment_number, student_id, amount_kobo, currency, method, paid_on,
         reference_text, confirmation, idempotency_key, recorded_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8,'staff_recorded',$9,$10)`,
      [
        paymentId,
        paymentNumber,
        input.studentId,
        amount,
        FEE_CURRENCY,
        input.method,
        paidOn,
        input.referenceText?.trim() || null,
        key,
        accountId,
      ],
    );
    for (const alloc of input.allocations) {
      await client.query(
        `INSERT INTO payment_allocations (id, payment_id, invoice_id, amount_kobo)
         VALUES ($1,$2,$3,$4)`,
        [newId(), paymentId, alloc.invoiceId, asKobo(alloc.amountKobo, 'allocation')],
      );
    }
    const receiptNumber = await allocateFinanceNumber(client, 'receipt', yk);
    await client.query(
      `INSERT INTO payment_receipts (id, receipt_number, payment_id, issued_by)
       VALUES ($1,$2,$3,$4)`,
      [newId(), receiptNumber, paymentId, accountId],
    );
    await audit(
      client,
      accountId,
      'fee.payment.post',
      'fee_payment',
      paymentId,
      `${paymentNumber} staff_recorded`,
    );
    await syncStudentBursaryDerivedFields(client, input.studentId);
    const { journalPaymentPost } = await import('./journals.js');
    await journalPaymentPost(client, accountId, {
      paymentId,
      paymentNumber,
      occurredOn: paidOn,
      amountKobo: amount,
    });
    await client.query('COMMIT');
    return getPayment(client, accountId, paymentId);
  } catch (err) {
    await client.query('ROLLBACK');
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      const replay = await client.query(`SELECT id FROM fee_payments WHERE idempotency_key = $1`, [
        key,
      ]);
      if (replay.rows[0]) return getPayment(client, accountId, String(replay.rows[0].id));
    }
    throw err;
  }
}

/** Gateway-confirmed Paystack post. Not a staff-recorded cash/POS/bank memo. */
export async function recordGatewayConfirmedPayment(
  client: PoolClient,
  accountId: string,
  input: {
    studentId: string;
    amountKobo: number;
    paidOn: string;
    referenceText: string;
    idempotencyKey: string;
    allocations: Array<{ invoiceId: string; amountKobo: number }>;
    source:
      | 'paystack_webhook'
      | 'bachs_webhook'
      | 'flutterwave_webhook'
      | 'stripe_webhook'
      | 'nomba_webhook';
  },
): Promise<PaymentRecord> {
  if (
    input.source !== 'paystack_webhook' &&
    input.source !== 'bachs_webhook' &&
    input.source !== 'flutterwave_webhook' &&
    input.source !== 'stripe_webhook' &&
    input.source !== 'nomba_webhook'
  ) {
    throw new TenantAccessError('PAYMENT_SOURCE_INVALID', 'gateway posts are webhook-only');
  }
  const rail =
    input.source === 'bachs_webhook'
      ? 'bachs'
      : input.source === 'flutterwave_webhook'
        ? 'flutterwave'
        : input.source === 'stripe_webhook'
          ? 'stripe'
          : input.source === 'nomba_webhook'
            ? 'nomba'
            : 'paystack';
  const amount = asKobo(input.amountKobo, 'amountKobo');
  if (amount <= 0) throw new TenantAccessError('MONEY_INVALID', 'amount must be positive');
  const paidOn = requireIsoDate(input.paidOn, 'paidOn');
  const key = input.idempotencyKey.trim();
  if (key.length < 8 || key.length > 80) {
    throw new TenantAccessError('PAYMENT_INVALID', 'idempotencyKey required');
  }
  if (!input.allocations.length) {
    throw new TenantAccessError('PAYMENT_INVALID', 'at least one allocation is required');
  }
  const allocSum = input.allocations.reduce((s, a) => s + asKobo(a.amountKobo, 'allocation'), 0);
  if (allocSum !== amount) {
    throw new TenantAccessError(
      'PAYMENT_ALLOCATION_MISMATCH',
      'allocations must equal payment amount',
    );
  }
  const student = await client.query(`SELECT id, status FROM student_profiles WHERE id = $1`, [
    input.studentId,
  ]);
  if (!student.rows[0]) throw new TenantAccessError('STUDENT_NOT_FOUND', 'student not found');

  await client.query('BEGIN');
  try {
    const replay = await client.query(`SELECT id FROM fee_payments WHERE idempotency_key = $1`, [
      key,
    ]);
    if (replay.rows[0]) {
      await client.query('COMMIT');
      return getPayment(client, accountId, String(replay.rows[0].id), input.source);
    }
    const invoiceIds = [...new Set(input.allocations.map((a) => a.invoiceId))];
    invoiceIds.sort();
    for (const invoiceId of invoiceIds) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`fee-pay:${invoiceId}`]);
    }
    let yk = '';
    for (const alloc of input.allocations) {
      const inv = await client.query(
        `SELECT id, student_id, status, total_kobo, currency, academic_year_id
         FROM student_invoices WHERE id = $1 FOR UPDATE`,
        [alloc.invoiceId],
      );
      if (!inv.rows[0]) throw new TenantAccessError('INVOICE_NOT_FOUND', 'invoice not found');
      if (inv.rows[0].student_id !== input.studentId) {
        throw new TenantAccessError(
          'PAYMENT_STUDENT_MISMATCH',
          'invoice belongs to another student',
        );
      }
      if (inv.rows[0].status !== 'issued') {
        throw new TenantAccessError(
          'INVOICE_STATUS_INVALID',
          'cannot allocate to a voided invoice',
        );
      }
      const allocated = await allocatedForInvoice(client, alloc.invoiceId);
      const next = allocated + asKobo(alloc.amountKobo, 'allocation');
      if (next > Number(inv.rows[0].total_kobo)) {
        throw new TenantAccessError(
          'PAYMENT_OVER_ALLOCATION',
          'allocation exceeds outstanding balance',
        );
      }
      if (!yk) yk = await yearKey(client, String(inv.rows[0].academic_year_id));
    }
    const paymentId = newId();
    const paymentNumber = await allocateFinanceNumber(client, 'payment', yk);
    await client.query(
      `INSERT INTO fee_payments (
         id, payment_number, student_id, amount_kobo, currency, method, paid_on,
         reference_text, confirmation, idempotency_key, recorded_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8,'gateway_confirmed',$9,$10)`,
      [
        paymentId,
        paymentNumber,
        input.studentId,
        amount,
        FEE_CURRENCY,
        rail,
        paidOn,
        input.referenceText.trim().slice(0, 80),
        key,
        accountId,
      ],
    );
    for (const alloc of input.allocations) {
      await client.query(
        `INSERT INTO payment_allocations (id, payment_id, invoice_id, amount_kobo)
         VALUES ($1,$2,$3,$4)`,
        [newId(), paymentId, alloc.invoiceId, asKobo(alloc.amountKobo, 'allocation')],
      );
    }
    const receiptNumber = await allocateFinanceNumber(client, 'receipt', yk);
    await client.query(
      `INSERT INTO payment_receipts (id, receipt_number, payment_id, issued_by)
       VALUES ($1,$2,$3,$4)`,
      [newId(), receiptNumber, paymentId, accountId],
    );
    await audit(
      client,
      accountId,
      'fee.payment.post',
      'fee_payment',
      paymentId,
      `${paymentNumber} gateway_confirmed ${rail}`,
    );
    await syncStudentBursaryDerivedFields(client, input.studentId);
    const { journalPaymentPost } = await import('./journals.js');
    await journalPaymentPost(client, accountId, {
      paymentId,
      paymentNumber,
      occurredOn: paidOn,
      amountKobo: amount,
    });
    await client.query('COMMIT');
    return getPayment(client, accountId, paymentId, input.source);
  } catch (err) {
    await client.query('ROLLBACK');
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      const replay = await client.query(`SELECT id FROM fee_payments WHERE idempotency_key = $1`, [
        key,
      ]);
      if (replay.rows[0]) {
        return getPayment(client, accountId, String(replay.rows[0].id), input.source);
      }
    }
    throw err;
  }
}

export async function reversePayment(
  client: PoolClient,
  accountId: string,
  paymentId: string,
  reason: string,
): Promise<PaymentRecord> {
  await requireFeePaymentWrite(client, accountId);
  const trimmed = reason.trim();
  if (trimmed.length < 3) {
    throw new TenantAccessError('PAYMENT_REASON_REQUIRED', 'reversal reason required');
  }
  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`fee-rev:${paymentId}`]);
    const current = await client.query(`SELECT * FROM fee_payments WHERE id = $1 FOR UPDATE`, [
      paymentId,
    ]);
    if (!current.rows[0]) throw new TenantAccessError('PAYMENT_NOT_FOUND', 'payment not found');
    if (current.rows[0].status === 'reversed') {
      await client.query('COMMIT');
      return getPayment(client, accountId, paymentId);
    }
    // Full reversal remains distinct from a refund. Refunds already returned cash against
    // this payment; reversing would leave ambiguous history — require no recorded refunds.
    const refunds = await client.query(
      `SELECT count(*)::int AS c FROM payment_refunds WHERE payment_id = $1 AND status = 'recorded'`,
      [paymentId],
    );
    if (Number(refunds.rows[0]?.c ?? 0) > 0) {
      throw new TenantAccessError(
        'PAYMENT_HAS_REFUNDS',
        'cannot reverse a payment that has recorded refunds; refunds already adjust balances',
      );
    }
    await client.query(
      `UPDATE fee_payments
       SET status = 'reversed', reversed_at = now(), reversed_by = $2, reverse_reason = $3
       WHERE id = $1`,
      [paymentId, accountId, trimmed],
    );
    await audit(client, accountId, 'fee.payment.reverse', 'fee_payment', paymentId, trimmed);
    await syncStudentBursaryDerivedFields(client, String(current.rows[0].student_id));
    const { journalPaymentReverse } = await import('./journals.js');
    await journalPaymentReverse(client, accountId, {
      paymentId,
      paymentNumber: String(current.rows[0].payment_number),
      occurredOn: isoDate(new Date()),
      amountKobo: Number(current.rows[0].amount_kobo),
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return getPayment(client, accountId, paymentId);
}

/**
 * Staff-recorded refund against a posted payment allocation for one invoice.
 * Not bank-confirmed. Single-step execution (maker-checker OPEN / OD-40).
 * Idempotent via idempotencyKey. Concurrent refunds locked on payment + invoice.
 */
export async function recordPaymentRefund(
  client: PoolClient,
  accountId: string,
  paymentId: string,
  input: {
    invoiceId: string;
    amountKobo: number;
    reason: string;
    idempotencyKey: string;
  },
): Promise<{ payment: PaymentRecord; refund: PaymentRefund }> {
  await requireFeePaymentWrite(client, accountId);
  const amount = asKobo(input.amountKobo, 'amountKobo');
  if (amount <= 0) throw new TenantAccessError('MONEY_INVALID', 'refund amount must be positive');
  const reason = input.reason.trim();
  if (reason.length < 3) {
    throw new TenantAccessError('REFUND_REASON_REQUIRED', 'refund reason required');
  }
  const key = input.idempotencyKey.trim();
  if (key.length < 8 || key.length > 80) {
    throw new TenantAccessError('REFUND_INVALID', 'idempotencyKey required');
  }

  await client.query('BEGIN');
  try {
    const replay = await client.query(
      `SELECT id, payment_id FROM payment_refunds WHERE idempotency_key = $1`,
      [key],
    );
    if (replay.rows[0]) {
      await client.query('COMMIT');
      const payment = await getPayment(client, accountId, String(replay.rows[0].payment_id));
      const refund = payment.refunds.find((r) => r.id === String(replay.rows[0].id));
      if (!refund) throw new TenantAccessError('REFUND_NOT_FOUND', 'idempotent refund missing');
      return { payment, refund };
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`fee-ref:${paymentId}`]);
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `fee-pay:${input.invoiceId}`,
    ]);

    const paymentRow = await client.query(`SELECT * FROM fee_payments WHERE id = $1 FOR UPDATE`, [
      paymentId,
    ]);
    if (!paymentRow.rows[0]) throw new TenantAccessError('PAYMENT_NOT_FOUND', 'payment not found');
    if (paymentRow.rows[0].status !== 'posted') {
      throw new TenantAccessError('PAYMENT_NOT_REFUNDABLE', 'only posted payments can be refunded');
    }

    const alloc = await client.query(
      `SELECT amount_kobo FROM payment_allocations
       WHERE payment_id = $1 AND invoice_id = $2 FOR UPDATE`,
      [paymentId, input.invoiceId],
    );
    if (!alloc.rows[0]) {
      throw new TenantAccessError(
        'REFUND_ALLOCATION_REQUIRED',
        'refund invoice must be an allocation of this payment',
      );
    }
    const inv = await client.query(
      `SELECT id, status, student_id FROM student_invoices WHERE id = $1 FOR UPDATE`,
      [input.invoiceId],
    );
    if (!inv.rows[0]) throw new TenantAccessError('INVOICE_NOT_FOUND', 'invoice not found');
    if (inv.rows[0].status !== 'issued') {
      throw new TenantAccessError(
        'INVOICE_STATUS_INVALID',
        'cannot refund against a voided invoice',
      );
    }
    if (String(inv.rows[0].student_id) !== String(paymentRow.rows[0].student_id)) {
      throw new TenantAccessError('REFUND_STUDENT_MISMATCH', 'invoice/payment student mismatch');
    }

    const priorOnAlloc = await client.query<{ n: string }>(
      `SELECT COALESCE(SUM(amount_kobo), 0)::bigint AS n
       FROM payment_refunds
       WHERE payment_id = $1 AND invoice_id = $2 AND status = 'recorded'`,
      [paymentId, input.invoiceId],
    );
    const allocAmount = Number(alloc.rows[0].amount_kobo);
    const alreadyRefundedOnAlloc = Number(priorOnAlloc.rows[0]?.n ?? 0);
    if (alreadyRefundedOnAlloc + amount > allocAmount) {
      throw new TenantAccessError(
        'REFUND_EXCEEDS_ALLOCATION',
        'refund exceeds remaining refundable amount for this payment allocation',
      );
    }

    const priorOnPayment = await client.query<{ n: string }>(
      `SELECT COALESCE(SUM(amount_kobo), 0)::bigint AS n
       FROM payment_refunds WHERE payment_id = $1 AND status = 'recorded'`,
      [paymentId],
    );
    const paymentAmount = Number(paymentRow.rows[0].amount_kobo);
    if (Number(priorOnPayment.rows[0]?.n ?? 0) + amount > paymentAmount) {
      throw new TenantAccessError(
        'REFUND_EXCEEDS_PAYMENT',
        'refund exceeds remaining refundable payment amount',
      );
    }

    const yk = await yearKey(
      client,
      String(
        (
          await client.query(`SELECT academic_year_id FROM student_invoices WHERE id = $1`, [
            input.invoiceId,
          ])
        ).rows[0].academic_year_id,
      ),
    );
    const refundId = newId();
    const refundNumber = await allocateFinanceNumber(client, 'refund', yk);
    await client.query(
      `INSERT INTO payment_refunds (
         id, refund_number, payment_id, invoice_id, amount_kobo, currency, reason,
         confirmation, status, idempotency_key, recorded_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'staff_recorded','recorded',$8,$9)`,
      [
        refundId,
        refundNumber,
        paymentId,
        input.invoiceId,
        amount,
        FEE_CURRENCY,
        reason,
        key,
        accountId,
      ],
    );
    await audit(
      client,
      accountId,
      'fee.refund.record',
      'payment_refund',
      refundId,
      `${refundNumber} staff_recorded ${amount}`,
    );
    await syncStudentBursaryDerivedFields(client, String(paymentRow.rows[0].student_id));
    const { journalRefund } = await import('./journals.js');
    await journalRefund(client, accountId, {
      refundId,
      refundNumber,
      occurredOn: new Date().toISOString().slice(0, 10),
      amountKobo: amount,
    });
    await client.query('COMMIT');
    const payment = await getPayment(client, accountId, paymentId);
    const refund = payment.refunds.find((x) => x.id === refundId);
    if (!refund) throw new TenantAccessError('REFUND_NOT_FOUND', 'refund create failed');
    return { payment, refund };
  } catch (err) {
    await client.query('ROLLBACK');
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      const replay = await client.query(
        `SELECT id, payment_id FROM payment_refunds WHERE idempotency_key = $1`,
        [key],
      );
      if (replay.rows[0]) {
        const payment = await getPayment(client, accountId, String(replay.rows[0].payment_id));
        const refund = payment.refunds.find((r) => r.id === String(replay.rows[0].id));
        if (refund) return { payment, refund };
      }
    }
    throw err;
  }
}

export async function setInvoicePaymentPromise(
  client: PoolClient,
  accountId: string,
  invoiceId: string,
  input: { promisedPayOn: string | null; promisedNote?: string | null },
): Promise<Invoice> {
  await requireFeeFinanceWrite(client, accountId);
  const existing = await getInvoice(client, accountId, invoiceId);
  if (existing.status !== 'issued') {
    throw new TenantAccessError('INVOICE_NOT_ISSUED', 'Only issued invoices can carry a promise');
  }
  if (existing.settlement === 'paid') {
    throw new TenantAccessError('INVOICE_ALREADY_PAID', 'Paid invoices cannot carry a promise');
  }
  let promisedPayOn: string | null = null;
  if (input.promisedPayOn != null && String(input.promisedPayOn).trim()) {
    promisedPayOn = requireIsoDate(String(input.promisedPayOn), 'promisedPayOn');
  }
  const promisedNote =
    input.promisedNote === undefined
      ? existing.promisedNote
      : input.promisedNote?.trim().slice(0, 1000) || null;
  await client.query(
    `UPDATE student_invoices
     SET promised_pay_on = $2::date,
         promised_note = $3,
         promised_by = CASE WHEN $2::date IS NULL THEN NULL ELSE $4::uuid END,
         promised_at = CASE WHEN $2::date IS NULL THEN NULL ELSE now() END
     WHERE id = $1`,
    [invoiceId, promisedPayOn, promisedNote, accountId],
  );
  await audit(
    client,
    accountId,
    'fee.invoice.promise',
    'student_invoice',
    invoiceId,
    promisedPayOn ? `promised pay on ${promisedPayOn}` : 'cleared payment promise',
  );
  await syncStudentBursaryDerivedFields(client, existing.studentId);
  return getInvoice(client, accountId, invoiceId);
}

export async function setInvoiceSchoolTransport(
  client: PoolClient,
  accountId: string,
  invoiceId: string,
  usesSchoolTransport: boolean,
): Promise<Invoice> {
  await requireFeeFinanceWrite(client, accountId);
  const existing = await getInvoice(client, accountId, invoiceId);
  if (existing.status !== 'issued') {
    throw new TenantAccessError(
      'INVOICE_NOT_ISSUED',
      'Only issued invoices can set school transport',
    );
  }
  await client.query(
    `UPDATE student_invoices
     SET uses_school_transport = $2
     WHERE id = $1`,
    [invoiceId, Boolean(usesSchoolTransport)],
  );
  await audit(
    client,
    accountId,
    'fee.invoice.transport',
    'student_invoice',
    invoiceId,
    usesSchoolTransport ? 'uses school transport' : 'no school transport',
  );
  await syncStudentBursaryDerivedFields(client, existing.studentId);
  return getInvoice(client, accountId, invoiceId);
}

export type StudentFeeAccountRow = {
  invoiceId: string;
  invoiceNumber: string;
  dueOn: string;
  nextDueOn: string | null;
  currency: string;
  totalKobo: number;
  outstandingKobo: number;
  settlement: Settlement;
  accountStatus: FeeAccountStatus;
  accountStatusLabel: string;
  usesSchoolTransport: boolean;
  promisedPayOn: string | null;
  promisedNote: string | null;
  termName: string | null;
  yearName: string | null;
  description: string;
};

export async function listStudentFeeAccounts(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<{
  rows: StudentFeeAccountRow[];
  summary: {
    owingCount: number;
    paidCount: number;
    promisedCount: number;
    outstandingKobo: number;
    nextDueOn: string | null;
  };
  canEdit: boolean;
}> {
  if (!(await accountCanViewStudentFees(client, accountId, studentId))) {
    throw new TenantAccessError('FEE_VIEW_DENIED', 'Not allowed to view fees for this student');
  }
  const invoices = await listInvoices(client, accountId, { studentId });
  const termMeta = await client.query(
    `SELECT i.id AS invoice_id, t.name AS term_name, y.name AS year_name, s.name AS schedule_name
     FROM student_invoices i
     JOIN academic_terms t ON t.id = i.academic_term_id
     JOIN academic_years y ON y.id = i.academic_year_id
     JOIN fee_schedules s ON s.id = i.fee_schedule_id
     WHERE i.student_id = $1`,
    [studentId],
  );
  const metaById = new Map(
    termMeta.rows.map((r) => [
      String(r.invoice_id),
      {
        termName: String(r.term_name),
        yearName: String(r.year_name),
        scheduleName: String(r.schedule_name),
      },
    ]),
  );
  const labelFor = (status: FeeAccountStatus): string => {
    if (status === 'fully_paid') return 'Fully paid';
    if (status === 'promised') return 'Promised to pay';
    if (status === 'voided') return 'Voided';
    return 'Owing';
  };
  const rows: StudentFeeAccountRow[] = invoices.map((inv) => {
    const meta = metaById.get(inv.id);
    const nextDueOn =
      inv.accountStatus === 'fully_paid' || inv.accountStatus === 'voided'
        ? null
        : inv.promisedPayOn && inv.promisedPayOn < inv.dueOn
          ? inv.promisedPayOn
          : inv.accountStatus === 'promised' && inv.promisedPayOn
            ? inv.promisedPayOn
            : inv.dueOn;
    return {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      dueOn: inv.dueOn,
      nextDueOn,
      currency: inv.currency,
      totalKobo: inv.totalKobo,
      outstandingKobo: inv.outstandingKobo,
      settlement: inv.settlement,
      accountStatus: inv.accountStatus,
      accountStatusLabel: labelFor(inv.accountStatus),
      usesSchoolTransport: inv.usesSchoolTransport,
      promisedPayOn: inv.promisedPayOn,
      promisedNote: inv.promisedNote,
      termName: meta?.termName ?? null,
      yearName: meta?.yearName ?? null,
      description: meta?.scheduleName ?? inv.invoiceNumber,
    };
  });
  const open = rows.filter((r) => r.accountStatus === 'owing' || r.accountStatus === 'promised');
  const nextDueOn =
    open
      .map((r) => r.nextDueOn)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? null;
  return {
    rows,
    summary: {
      owingCount: rows.filter((r) => r.accountStatus === 'owing').length,
      paidCount: rows.filter((r) => r.accountStatus === 'fully_paid').length,
      promisedCount: rows.filter((r) => r.accountStatus === 'promised').length,
      outstandingKobo: rows.reduce((s, r) => s + r.outstandingKobo, 0),
      nextDueOn,
    },
    canEdit: await accountCanEditStudentFees(client, accountId),
  };
}
