import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import {
  FEE_CURRENCY,
  asKobo,
  computeDiscountKobo,
  generateInvoices,
  settlementOf,
  suggestFeePaymentRiskFromAccounts,
  type FeePaymentRiskValue,
} from './fees.js';
import { createInAppNotification } from './messaging.js';
import { escapeCsvCell } from './file-validation.js';
import {
  journalExpense,
  journalInvoiceIssue,
  listJournals,
  getJournalDetail,
} from './journals.js';
import { compareClassLadderNames } from './academics.js';

export type FinanceHoldScope = 'portal' | 'results' | 'enrolment' | 'all';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REMINDERS_PER_BATCH = 200;

export function requireLedgerUuid(value: string | undefined, field: string): string {
  const v = String(value ?? '').trim();
  if (!UUID_RE.test(v)) {
    throw new TenantAccessError('LEDGER_INVALID', `${field} is required`);
  }
  return v;
}

function optionalLedgerUuid(value: string | null | undefined, field: string): string | null {
  if (value == null || String(value).trim() === '') return null;
  return requireLedgerUuid(value, field);
}

function requireIsoDate(value: string | undefined, field: string): string {
  const v = String(value ?? '').trim();
  if (!ISO_DATE_RE.test(v)) {
    throw new TenantAccessError('LEDGER_INVALID', `${field} must be YYYY-MM-DD`);
  }
  return v;
}

async function requireFeeStaff(client: PoolClient, accountId: string): Promise<void> {
  const flags = await discountActor(client, accountId);
  if (!flags.admin && !flags.finance) {
    throw new TenantAccessError(
      'FEE_ADMIN_REQUIRED',
      'Accounts & Ledger operations require school_admin, bursar, or accounts',
    );
  }
}

async function discountActor(
  client: PoolClient,
  accountId: string,
): Promise<{ admin: boolean; finance: boolean }> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const bursar = await accountHasRole(client, accountId, 'bursar');
  const accounts = await accountHasRole(client, accountId, 'accounts');
  return { admin, finance: bursar || accounts };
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

function isoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const HUB_BILLING_WEEKS = 16;

function utcDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function fromUtcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Sixteen equal buckets across the term, matching the bursary Finance dashboard. */
export function billingWindow(
  startsOn: string,
  endsOn: string,
  today: string,
  weekCount = HUB_BILLING_WEEKS,
): { weekCount: number; currentWeek: number; weekEnds: string[] } {
  const start = utcDay(startsOn);
  const end = utcDay(endsOn);
  const now = utcDay(today);
  const span = Math.max(utcDay('1970-01-02') - utcDay('1970-01-01'), end - start);
  const weekEnds: string[] = [];
  for (let i = 1; i <= weekCount; i += 1) {
    weekEnds.push(fromUtcDay(start + Math.round((span * i) / weekCount)));
  }
  let currentWeek = 1;
  if (now >= end) currentWeek = weekCount;
  else if (now > start) {
    currentWeek = Math.min(
      weekCount,
      Math.max(1, Math.floor(((now - start) / span) * weekCount) + 1),
    );
  }
  return { weekCount, currentWeek, weekEnds };
}

async function allocatedForInvoice(client: PoolClient, invoiceId: string): Promise<number> {
  const result = await client.query<{ n: string }>(
    `SELECT (
       COALESCE((
         SELECT SUM(a.amount_kobo)::bigint FROM payment_allocations a
         JOIN fee_payments p ON p.id = a.payment_id
         WHERE a.invoice_id = $1 AND p.status = 'posted'
       ), 0)
       -
       COALESCE((
         SELECT SUM(r.amount_kobo)::bigint FROM payment_refunds r
         JOIN fee_payments p ON p.id = r.payment_id
         WHERE r.invoice_id = $1 AND r.status = 'recorded' AND p.status = 'posted'
       ), 0)
     )::text AS n`,
    [invoiceId],
  );
  return Math.max(0, Number(result.rows[0]?.n ?? 0));
}

export async function studentOutstandingKobo(client: PoolClient, studentId: string): Promise<number> {
  const inv = await client.query(
    `SELECT id, total_kobo FROM student_invoices WHERE student_id = $1 AND status = 'issued'`,
    [studentId],
  );
  let due = 0;
  for (const row of inv.rows) {
    due += Math.max(0, Number(row.total_kobo) - (await allocatedForInvoice(client, String(row.id))));
  }
  return due;
}

export async function studentOverdueOutstandingKobo(
  client: PoolClient,
  studentId: string,
): Promise<number> {
  const inv = await client.query(
    `SELECT id, total_kobo FROM student_invoices
     WHERE student_id = $1 AND status = 'issued' AND due_on < CURRENT_DATE`,
    [studentId],
  );
  let due = 0;
  for (const row of inv.rows) {
    due += Math.max(0, Number(row.total_kobo) - (await allocatedForInvoice(client, String(row.id))));
  }
  return due;
}

async function loadHoldPolicy(client: PoolClient): Promise<{
  autoBlockPortal: boolean;
  autoBlockResults: boolean;
  autoBlockEnrolment: boolean;
}> {
  const row = await client.query(
    `SELECT auto_block_portal, auto_block_results, auto_block_enrolment
     FROM finance_hold_policies ORDER BY updated_at DESC LIMIT 1`,
  );
  if (!row.rows[0]) {
    return { autoBlockPortal: true, autoBlockResults: true, autoBlockEnrolment: true };
  }
  return {
    autoBlockPortal: Boolean(row.rows[0].auto_block_portal),
    autoBlockResults: Boolean(row.rows[0].auto_block_results),
    autoBlockEnrolment: Boolean(row.rows[0].auto_block_enrolment),
  };
}

export async function isFinanceHoldActive(
  client: PoolClient,
  studentId: string,
  scope: Exclude<FinanceHoldScope, 'all'>,
): Promise<{ blocked: boolean; reason: string | null }> {
  const manual = await client.query(
    `SELECT reason FROM finance_holds
     WHERE student_id = $1 AND cleared_at IS NULL
       AND (scope = $2 OR scope = 'all')
     ORDER BY created_at DESC LIMIT 1`,
    [studentId, scope],
  );
  if (manual.rows[0]) {
    return { blocked: true, reason: 'Outstanding fees must be cleared' };
  }
  const policy = await loadHoldPolicy(client);
  const auto =
    (scope === 'portal' && policy.autoBlockPortal) ||
    (scope === 'results' && policy.autoBlockResults) ||
    (scope === 'enrolment' && policy.autoBlockEnrolment);
  if (!auto) return { blocked: false, reason: null };
  const overdue = await studentOverdueOutstandingKobo(client, studentId);
  if (overdue > 0) {
    return { blocked: true, reason: 'Outstanding fees must be cleared' };
  }
  return { blocked: false, reason: null };
}

export async function assertNoFinanceHold(
  client: PoolClient,
  studentId: string,
  scope: Exclude<FinanceHoldScope, 'all'>,
): Promise<void> {
  const hold = await isFinanceHoldActive(client, studentId, scope);
  if (!hold.blocked) return;
  const code =
    scope === 'results'
      ? 'FEE_HOLD_RESULTS'
      : scope === 'enrolment'
        ? 'FEE_HOLD_ENROLMENT'
        : 'FEE_HOLD_PORTAL';
  throw new TenantAccessError(code, hold.reason ?? 'Outstanding fees must be cleared');
}

export async function listFeeCategories(client: PoolClient, accountId: string) {
  await requireFeeStaff(client, accountId);
  const cats = await client.query(
    `SELECT c.id, c.name, c.description,
            (SELECT count(*)::int FROM fee_catalog_items i WHERE i.category_id = c.id) AS item_count
     FROM fee_categories c ORDER BY c.name ASC`,
  );
  return cats.rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: r.description == null ? null : String(r.description),
    itemCount: Number(r.item_count),
  }));
}

export async function createFeeCategory(
  client: PoolClient,
  accountId: string,
  input: { name: string; description?: string | null | undefined },
) {
  await requireFeeStaff(client, accountId);
  const name = input.name.trim();
  const id = newId();
  try {
    await client.query(
      `INSERT INTO fee_categories (id, name, description, created_by) VALUES ($1,$2,$3,$4)`,
      [id, name, input.description?.trim() || null, accountId],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError('FEE_CATEGORY_EXISTS', 'A category with this name already exists');
    }
    throw err;
  }
  await audit(client, accountId, 'ledger.category.create', 'fee_category', id, name);
  return { id, name, description: input.description?.trim() || null, itemCount: 0 };
}

export async function listCatalogItems(
  client: PoolClient,
  accountId: string,
  categoryId: string,
) {
  await requireFeeStaff(client, accountId);
  const category = requireLedgerUuid(categoryId, 'categoryId');
  const rows = await client.query(
    `SELECT i.*, gl.display_name AS level_name, a.code AS arm_code,
            y.name AS year_name, t.name AS term_name
     FROM fee_catalog_items i
     LEFT JOIN grade_levels gl ON gl.id = i.grade_level_id
     LEFT JOIN class_arms a ON a.id = i.class_arm_id
     LEFT JOIN academic_years y ON y.id = i.academic_year_id
     LEFT JOIN academic_terms t ON t.id = i.academic_term_id
     WHERE i.category_id = $1
     ORDER BY i.name ASC`,
    [category],
  );
  return rows.rows.map((r) => mapCatalogItem(r as Record<string, unknown>));
}

function mapCatalogItem(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    categoryId: String(r.category_id),
    name: String(r.name),
    amountKobo: Number(r.amount_kobo),
    currency: String(r.currency),
    gradeLevelId: r.grade_level_id == null ? null : String(r.grade_level_id),
    classArmId: r.class_arm_id == null ? null : String(r.class_arm_id),
    academicYearId: r.academic_year_id == null ? null : String(r.academic_year_id),
    academicTermId: r.academic_term_id == null ? null : String(r.academic_term_id),
    active: Boolean(r.active),
    levelName: r.level_name == null ? null : String(r.level_name),
    armCode: r.arm_code == null ? null : String(r.arm_code),
    yearName: r.year_name == null ? null : String(r.year_name),
    termName: r.term_name == null ? null : String(r.term_name),
  };
}

export async function createCatalogItem(
  client: PoolClient,
  accountId: string,
  input: {
    categoryId: string;
    name: string;
    amountKobo: number;
    gradeLevelId?: string | null | undefined;
    classArmId?: string | null | undefined;
    academicYearId?: string | null | undefined;
    academicTermId?: string | null | undefined;
  },
) {
  await requireFeeStaff(client, accountId);
  const categoryId = requireLedgerUuid(input.categoryId, 'categoryId');
  const cat = await client.query(`SELECT id FROM fee_categories WHERE id = $1`, [categoryId]);
  if (!cat.rows[0]) throw new TenantAccessError('FEE_CATEGORY_NOT_FOUND', 'category not found');
  const amount = asKobo(input.amountKobo, 'catalog amount');
  const id = newId();
  await client.query(
    `INSERT INTO fee_catalog_items (
       id, category_id, name, amount_kobo, grade_level_id, class_arm_id,
       academic_year_id, academic_term_id, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      id,
      categoryId,
      input.name.trim(),
      amount,
      optionalLedgerUuid(input.gradeLevelId, 'gradeLevelId'),
      optionalLedgerUuid(input.classArmId, 'classArmId'),
      optionalLedgerUuid(input.academicYearId, 'academicYearId'),
      optionalLedgerUuid(input.academicTermId, 'academicTermId'),
      accountId,
    ],
  );
  await audit(client, accountId, 'ledger.catalog.create', 'fee_catalog_item', id, input.name.trim());
  const rows = await client.query(`SELECT * FROM fee_catalog_items WHERE id = $1`, [id]);
  return mapCatalogItem(rows.rows[0] as Record<string, unknown>);
}

export async function listCharges(
  client: PoolClient,
  accountId: string,
  filter: { academicTermId: string; classGroupId: string },
) {
  await requireFeeStaff(client, accountId);
  const academicTermId = requireLedgerUuid(filter.academicTermId, 'academicTermId');
  const classGroupId = requireLedgerUuid(filter.classGroupId, 'classGroupId');
  const rows = await client.query(
    `SELECT c.*, sp.given_name, sp.family_name, sp.admission_number,
            i.invoice_number
     FROM student_charges c
     JOIN student_profiles sp ON sp.id = c.student_id
     LEFT JOIN student_invoices i ON i.id = c.invoice_id
     WHERE c.academic_term_id = $1 AND c.class_group_id = $2
     ORDER BY sp.family_name, sp.given_name, c.created_at`,
    [academicTermId, classGroupId],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    studentId: String(r.student_id),
    studentName: `${r.family_name}, ${r.given_name}`,
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
    name: String(r.name),
    amountKobo: Number(r.amount_kobo),
    status: String(r.status),
    invoiceId: r.invoice_id == null ? null : String(r.invoice_id),
    invoiceNumber: r.invoice_number == null ? null : String(r.invoice_number),
  }));
}

export async function createCharge(
  client: PoolClient,
  accountId: string,
  input: {
    studentId: string;
    academicYearId: string;
    academicTermId: string;
    classGroupId: string;
    name: string;
    amountKobo: number;
  },
) {
  await requireFeeStaff(client, accountId);
  const studentId = requireLedgerUuid(input.studentId, 'studentId');
  const academicYearId = requireLedgerUuid(input.academicYearId, 'academicYearId');
  const academicTermId = requireLedgerUuid(input.academicTermId, 'academicTermId');
  const classGroupId = requireLedgerUuid(input.classGroupId, 'classGroupId');
  const enrolled = await client.query(
    `SELECT e.id
     FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     WHERE e.student_id = $1 AND e.class_group_id = $2 AND e.academic_year_id = $3
       AND e.status = 'enrolled' AND sp.status = 'active'`,
    [studentId, classGroupId, academicYearId],
  );
  if (!enrolled.rows[0]) {
    throw new TenantAccessError('CHARGE_INELIGIBLE', 'student is not enrolled in that class');
  }
  const term = await client.query(
    `SELECT academic_year_id FROM academic_terms WHERE id = $1`,
    [academicTermId],
  );
  if (!term.rows[0] || String(term.rows[0].academic_year_id) !== academicYearId) {
    throw new TenantAccessError('FEE_SCOPE_INVALID', 'term is not in that academic year');
  }
  const id = newId();
  await client.query(
    `INSERT INTO student_charges (
       id, student_id, academic_year_id, academic_term_id, class_group_id,
       name, amount_kobo, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      studentId,
      academicYearId,
      academicTermId,
      classGroupId,
      input.name.trim(),
      asKobo(input.amountKobo, 'charge'),
      accountId,
    ],
  );
  await audit(client, accountId, 'ledger.charge.create', 'student_charge', id, input.name.trim());
  return { id, status: 'pending' };
}

/**
 * Library fines become pending student_charges on the fee ledger (docs/03 LIB-01, docs/21 SG-10).
 * Librarian/admin may levy; invoicing/payment stay on Accounts. Invoiced rows are not rewritten.
 */
export async function syncLibraryFineCharge(
  client: PoolClient,
  accountId: string,
  input: { loanId: string; studentId: string; title: string; amountKobo: number },
): Promise<{ chargeId: string | null; status: 'pending' | 'invoiced' | 'cancelled' | 'none' }> {
  const loanId = requireLedgerUuid(input.loanId, 'loanId');
  const studentId = requireLedgerUuid(input.studentId, 'studentId');
  const amount = Math.trunc(Number(input.amountKobo ?? 0));
  if (!Number.isInteger(amount) || amount < 0 || amount > 100_000_000_000) {
    throw new TenantAccessError('MONEY_INVALID', 'fine must be integer kobo');
  }
  const loan = await client.query(
    `SELECT ledger_charge_id FROM library_loans WHERE id = $1 FOR UPDATE`,
    [loanId],
  );
  if (!loan.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Loan not found');
  const existingId = loan.rows[0].ledger_charge_id ? String(loan.rows[0].ledger_charge_id) : null;
  const name = `Library fine — ${input.title.trim().slice(0, 140)}`.slice(0, 160);

  if (existingId) {
    const charge = await client.query(
      `SELECT id, status, amount_kobo FROM student_charges WHERE id = $1 FOR UPDATE`,
      [existingId],
    );
    if (!charge.rows[0]) {
      throw new TenantAccessError('CHARGE_NOT_FOUND', 'Linked library charge is missing');
    }
    const status = String(charge.rows[0].status);
    const posted = Number(charge.rows[0].amount_kobo);
    if (status === 'invoiced') {
      if (amount === posted) return { chargeId: existingId, status: 'invoiced' };
      throw new TenantAccessError(
        'FINE_INVOICED',
        'This fine is already on an invoice. Accounts must reverse or add a new charge; the library desk cannot rewrite it.',
      );
    }
    if (status === 'pending') {
      if (amount <= 0) {
        await client.query(`UPDATE student_charges SET status = 'cancelled' WHERE id = $1 AND status = 'pending'`, [
          existingId,
        ]);
        await client.query(`UPDATE library_loans SET ledger_charge_id = NULL WHERE id = $1`, [loanId]);
        await audit(client, accountId, 'ledger.charge.cancel', 'student_charge', existingId, 'library fine waived');
        return { chargeId: null, status: 'cancelled' };
      }
      if (amount !== posted) {
        await client.query(`UPDATE student_charges SET amount_kobo = $2 WHERE id = $1 AND status = 'pending'`, [
          existingId,
          amount,
        ]);
        await audit(client, accountId, 'ledger.charge.patch', 'student_charge', existingId, name);
      }
      return { chargeId: existingId, status: 'pending' };
    }
    if (amount <= 0) {
      await client.query(`UPDATE library_loans SET ledger_charge_id = NULL WHERE id = $1`, [loanId]);
      return { chargeId: null, status: 'none' };
    }
  }

  if (amount <= 0) return { chargeId: null, status: 'none' };

  const term = await client.query(
    `SELECT id, academic_year_id FROM academic_terms
     WHERE CURRENT_DATE BETWEEN starts_on AND ends_on
     ORDER BY starts_on DESC LIMIT 1`,
  );
  if (!term.rows[0]) {
    throw new TenantAccessError('LIBRARY_NO_TERM', 'Set a current academic term before billing a library fine');
  }
  const academicYearId = String(term.rows[0].academic_year_id);
  const academicTermId = String(term.rows[0].id);
  const enrolled = await client.query(
    `SELECT e.class_group_id
     FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     WHERE e.student_id = $1 AND e.academic_year_id = $2 AND e.status = 'enrolled' AND sp.status = 'active'`,
    [studentId, academicYearId],
  );
  if (!enrolled.rows[0]) {
    throw new TenantAccessError('CHARGE_INELIGIBLE', 'Student is not enrolled in the current year');
  }
  const id = newId();
  await client.query(
    `INSERT INTO student_charges (
       id, student_id, academic_year_id, academic_term_id, class_group_id,
       name, amount_kobo, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      studentId,
      academicYearId,
      academicTermId,
      enrolled.rows[0].class_group_id,
      name,
      amount,
      accountId,
    ],
  );
  await client.query(`UPDATE library_loans SET ledger_charge_id = $2 WHERE id = $1`, [loanId, id]);
  await audit(client, accountId, 'ledger.charge.create', 'student_charge', id, name);
  return { chargeId: id, status: 'pending' };
}

export async function cancelCharge(
  client: PoolClient,
  accountId: string,
  chargeId: string,
): Promise<{ id: string; status: 'cancelled' }> {
  await requireFeeStaff(client, accountId);
  const id = requireLedgerUuid(chargeId, 'chargeId');
  const result = await client.query(
    `UPDATE student_charges SET status = 'cancelled'
     WHERE id = $1 AND status = 'pending'
     RETURNING id`,
    [id],
  );
  if (!result.rows[0]) {
    const existing = await client.query(`SELECT status FROM student_charges WHERE id = $1`, [id]);
    if (!existing.rows[0]) {
      throw new TenantAccessError('CHARGE_NOT_FOUND', 'charge not found');
    }
    throw new TenantAccessError('CHARGE_STATUS_INVALID', 'only a pending charge can be cancelled');
  }
  await audit(client, accountId, 'ledger.charge.cancel', 'student_charge', id, 'cancelled');
  return { id, status: 'cancelled' };
}

function discountDurationLabel(
  durationKind: string | null,
  yearName: string | null,
  termName: string | null,
  startsOn: string,
  endsOn: string,
): string {
  if (durationKind === 'term') return `Term — ${termName ?? '—'}`;
  if (durationKind === 'session') return `Session — ${yearName ?? '—'}`;
  if (durationKind === 'lifetime') return 'Lifetime';
  return `${startsOn} – ${endsOn}`;
}

function discountKoboFromStandingRule(grossKobo: number, kind: string, basisValue: number): number {
  if (kind === 'waiver') return Math.max(0, grossKobo);
  return computeDiscountKobo(grossKobo, kind as 'fixed' | 'percent', basisValue);
}

function freezeDiscountPayload(kind: string, basisValue: number): {
  kind: 'fixed' | 'percent';
  value: number;
} {
  if (kind === 'waiver') return { kind: 'percent', value: 100 };
  return { kind: kind as 'fixed' | 'percent', value: basisValue };
}

export async function listDiscountRules(client: PoolClient, accountId: string, studentId: string) {
  await requireFeeStaff(client, accountId);
  const sid = requireLedgerUuid(studentId, 'studentId');
  const rows = await client.query(
    `SELECT r.*, c.name AS category_name, i.name AS item_name,
            y.name AS year_name, t.name AS term_name
     FROM student_fee_discount_rules r
     LEFT JOIN fee_categories c ON c.id = r.fee_category_id
     LEFT JOIN fee_catalog_items i ON i.id = r.fee_catalog_item_id
     LEFT JOIN academic_years y ON y.id = r.academic_year_id
     LEFT JOIN academic_terms t ON t.id = r.academic_term_id
     WHERE r.student_id = $1
     ORDER BY r.starts_on DESC`,
    [sid],
  );
  return rows.rows.map((r) => {
    const startsOn = isoDate(r.starts_on as Date);
    const endsOn = isoDate(r.ends_on as Date);
    const durationKind = r.duration_kind == null ? null : String(r.duration_kind);
    const yearName = r.year_name == null ? null : String(r.year_name);
    const termName = r.term_name == null ? null : String(r.term_name);
    return {
      id: String(r.id),
      studentId: String(r.student_id),
      targetKind: String(r.target_kind),
      feeCategoryId: r.fee_category_id == null ? null : String(r.fee_category_id),
      feeCatalogItemId: r.fee_catalog_item_id == null ? null : String(r.fee_catalog_item_id),
      categoryName: r.category_name == null ? null : String(r.category_name),
      itemName: r.item_name == null ? null : String(r.item_name),
      kind: String(r.kind) as 'fixed' | 'percent' | 'waiver',
      basisValue: Number(r.basis_value),
      durationKind,
      academicYearId: r.academic_year_id == null ? null : String(r.academic_year_id),
      academicTermId: r.academic_term_id == null ? null : String(r.academic_term_id),
      yearName,
      termName,
      durationLabel: discountDurationLabel(durationKind, yearName, termName, startsOn, endsOn),
      startsOn,
      endsOn,
      reason: String(r.reason),
      active: Boolean(r.active),
      status: String(r.status ?? 'approved'),
      submittedBy: r.submitted_by == null ? null : String(r.submitted_by),
      approvedBy: r.approved_by == null ? null : String(r.approved_by),
    };
  });
}

export async function createDiscountRule(
  client: PoolClient,
  accountId: string,
  input: {
    studentId: string;
    targetKind: 'category' | 'item';
    feeCategoryId?: string | null | undefined;
    feeCatalogItemId?: string | null | undefined;
    kind: 'fixed' | 'percent' | 'waiver';
    basisValue?: number | undefined;
    durationKind: 'term' | 'session' | 'lifetime';
    academicYearId?: string | null | undefined;
    academicTermId?: string | null | undefined;
    reason: string;
  },
) {
  await requireFeeStaff(client, accountId);
  const studentId = requireLedgerUuid(input.studentId, 'studentId');
  const student = await client.query(`SELECT id FROM student_profiles WHERE id = $1`, [studentId]);
  if (!student.rows[0]) throw new TenantAccessError('STUDENT_NOT_FOUND', 'student not found');
  let basisValue: number;
  if (input.kind === 'waiver') {
    basisValue = 100;
  } else if (input.kind === 'percent') {
    basisValue = Number(input.basisValue);
    if (!Number.isInteger(basisValue) || basisValue < 1 || basisValue > 100) {
      throw new TenantAccessError('DISCOUNT_INVALID', 'percent must be an integer 1–100');
    }
  } else {
    basisValue = asKobo(Number(input.basisValue), 'discountValue');
  }
  const feeCategoryId =
    input.targetKind === 'category'
      ? requireLedgerUuid(input.feeCategoryId ?? '', 'feeCategoryId')
      : null;
  const feeCatalogItemId =
    input.targetKind === 'item'
      ? requireLedgerUuid(input.feeCatalogItemId ?? '', 'feeCatalogItemId')
      : null;
  if (feeCategoryId) {
    const cat = await client.query(`SELECT id FROM fee_categories WHERE id = $1`, [feeCategoryId]);
    if (!cat.rows[0]) throw new TenantAccessError('FEE_CATEGORY_NOT_FOUND', 'fee category not found');
  }
  if (feeCatalogItemId) {
    const item = await client.query(`SELECT id FROM fee_catalog_items WHERE id = $1`, [
      feeCatalogItemId,
    ]);
    if (!item.rows[0]) {
      throw new TenantAccessError('CATALOG_ITEM_NOT_FOUND', 'catalog item not found');
    }
  }
  let academicYearId: string | null = null;
  let academicTermId: string | null = null;
  let startsOn: string;
  let endsOn: string;
  if (input.durationKind === 'lifetime') {
    startsOn = '1900-01-01';
    endsOn = '9999-12-31';
  } else if (input.durationKind === 'session') {
    academicYearId = requireLedgerUuid(input.academicYearId ?? '', 'academicYearId');
    const year = await client.query(
      `SELECT starts_on, ends_on FROM academic_years WHERE id = $1`,
      [academicYearId],
    );
    if (!year.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');
    startsOn = isoDate(year.rows[0].starts_on as Date);
    endsOn = isoDate(year.rows[0].ends_on as Date);
  } else {
    academicYearId = requireLedgerUuid(input.academicYearId ?? '', 'academicYearId');
    academicTermId = requireLedgerUuid(input.academicTermId ?? '', 'academicTermId');
    const term = await client.query(
      `SELECT starts_on, ends_on, academic_year_id FROM academic_terms WHERE id = $1`,
      [academicTermId],
    );
    if (!term.rows[0]) throw new TenantAccessError('TERM_NOT_FOUND', 'academic term not found');
    if (String(term.rows[0].academic_year_id) !== academicYearId) {
      throw new TenantAccessError('LEDGER_INVALID', 'term does not belong to the academic year');
    }
    startsOn = isoDate(term.rows[0].starts_on as Date);
    endsOn = isoDate(term.rows[0].ends_on as Date);
  }
  const actor = await discountActor(client, accountId);
  const raisedByAdmin = actor.admin;
  const status = raisedByAdmin ? 'pending_apply' : 'pending_approval';
  const id = newId();
  try {
    await client.query(
      `INSERT INTO student_fee_discount_rules (
         id, student_id, target_kind, fee_category_id, fee_catalog_item_id,
         kind, basis_value, starts_on, ends_on, reason, created_by, active,
         status, submitted_by, submitted_at, approved_by, approved_at,
         duration_kind, academic_year_id, academic_term_id
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8::date,$9::date,$10,$11, FALSE,
         $12,$11,now(),$13, CASE WHEN $12 = 'pending_apply' THEN now() ELSE NULL END,
         $14,$15,$16
       )`,
      [
        id,
        studentId,
        input.targetKind,
        feeCategoryId,
        feeCatalogItemId,
        input.kind,
        basisValue,
        startsOn,
        endsOn,
        input.reason.trim(),
        accountId,
        status,
        raisedByAdmin ? accountId : null,
        input.durationKind,
        academicYearId,
        academicTermId,
      ],
    );
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '23514') {
      throw new TenantAccessError('DISCOUNT_INVALID', 'discount rule failed a store check');
    }
    if (code === '42703') {
      throw new TenantAccessError('DISCOUNT_INVALID', 'discount rule columns are not migrated');
    }
    throw err;
  }
  await audit(
    client,
    accountId,
    raisedByAdmin ? 'ledger.discount_rule.create_pending_apply' : 'ledger.discount_rule.create',
    'student_fee_discount_rule',
    id,
    input.reason.trim(),
  );
  return { id, status: status as 'pending_apply' | 'pending_approval', active: false as const };
}

export async function approveDiscountRule(
  client: PoolClient,
  accountId: string,
  ruleIdRaw: string,
) {
  await requireFeeStaff(client, accountId);
  const actor = await discountActor(client, accountId);
  if (!actor.admin) {
    throw new TenantAccessError(
      'DISCOUNT_ADMIN_REQUIRED',
      'school owner or admin must approve an accounts discount before it applies',
    );
  }
  const ruleId = requireLedgerUuid(ruleIdRaw, 'ruleId');
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT id, status, submitted_by, created_by FROM student_fee_discount_rules
       WHERE id = $1 FOR UPDATE`,
      [ruleId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('DISCOUNT_NOT_FOUND', 'discount rule not found');
    if (String(locked.rows[0].status) === 'approved') {
      await client.query('COMMIT');
      return { id: ruleId, status: 'approved' as const };
    }
    if (String(locked.rows[0].status) !== 'pending_approval') {
      throw new TenantAccessError(
        'DISCOUNT_STATUS_INVALID',
        'only an accounts-raised discount waiting for admin can be approved here',
      );
    }
    const maker = String(locked.rows[0].submitted_by ?? locked.rows[0].created_by ?? '');
    if (maker === accountId) {
      throw new TenantAccessError(
        'DISCOUNT_CHECKER_REQUIRED',
        'the accounts user who raised this discount cannot approve it',
      );
    }
    await client.query(
      `UPDATE student_fee_discount_rules
       SET status = 'approved', approved_by = $2, approved_at = now(), active = TRUE,
           applied_by = $2, applied_at = now()
       WHERE id = $1`,
      [ruleId, accountId],
    );
    await audit(
      client,
      accountId,
      'ledger.discount_rule.approve',
      'student_fee_discount_rule',
      ruleId,
      'approved',
    );
    await client.query('COMMIT');
    return { id: ruleId, status: 'approved' as const, active: true as const };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function applyDiscountRule(
  client: PoolClient,
  accountId: string,
  ruleIdRaw: string,
) {
  await requireFeeStaff(client, accountId);
  const actor = await discountActor(client, accountId);
  if (!actor.finance) {
    throw new TenantAccessError(
      'DISCOUNT_ACCOUNTS_REQUIRED',
      'accounts must double-check and apply an admin-raised discount',
    );
  }
  const ruleId = requireLedgerUuid(ruleIdRaw, 'ruleId');
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT id, status, submitted_by, created_by, active FROM student_fee_discount_rules
       WHERE id = $1 FOR UPDATE`,
      [ruleId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('DISCOUNT_NOT_FOUND', 'discount rule not found');
    if (String(locked.rows[0].status) === 'approved' && Boolean(locked.rows[0].active)) {
      await client.query('COMMIT');
      return { id: ruleId, status: 'approved' as const, active: true as const };
    }
    if (String(locked.rows[0].status) !== 'pending_apply') {
      throw new TenantAccessError(
        'DISCOUNT_STATUS_INVALID',
        'only an admin-raised discount waiting for accounts can be applied here',
      );
    }
    const maker = String(locked.rows[0].submitted_by ?? locked.rows[0].created_by ?? '');
    if (maker === accountId) {
      throw new TenantAccessError(
        'DISCOUNT_CHECKER_REQUIRED',
        'the school admin who raised this discount cannot apply it',
      );
    }
    await client.query(
      `UPDATE student_fee_discount_rules
       SET status = 'approved', active = TRUE, applied_by = $2, applied_at = now()
       WHERE id = $1`,
      [ruleId, accountId],
    );
    await audit(
      client,
      accountId,
      'ledger.discount_rule.apply',
      'student_fee_discount_rule',
      ruleId,
      'applied',
    );
    await client.query('COMMIT');
    return { id: ruleId, status: 'approved' as const, active: true as const };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function deactivateDiscountRule(
  client: PoolClient,
  accountId: string,
  ruleIdRaw: string,
) {
  await requireFeeStaff(client, accountId);
  const ruleId = requireLedgerUuid(ruleIdRaw, 'ruleId');
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT id, status, active FROM student_fee_discount_rules WHERE id = $1 FOR UPDATE`,
      [ruleId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('DISCOUNT_NOT_FOUND', 'discount rule not found');
    if (String(locked.rows[0].status) !== 'approved' || !Boolean(locked.rows[0].active)) {
      throw new TenantAccessError('DISCOUNT_STATUS_INVALID', 'only an approved active rule can be deactivated');
    }
    await client.query(`UPDATE student_fee_discount_rules SET active = FALSE WHERE id = $1`, [ruleId]);
    await audit(
      client,
      accountId,
      'ledger.discount_rule.deactivate',
      'student_fee_discount_rule',
      ruleId,
      'deactivated',
    );
    await client.query('COMMIT');
    return { id: ruleId, active: false as const, status: 'approved' as const };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function listExpenseCategories(client: PoolClient, accountId: string) {
  await requireFeeStaff(client, accountId);
  const rows = await client.query(`SELECT id, name FROM expense_categories ORDER BY name`);
  return rows.rows.map((r) => ({ id: String(r.id), name: String(r.name) }));
}

export async function createExpenseCategory(
  client: PoolClient,
  accountId: string,
  name: string,
) {
  await requireFeeStaff(client, accountId);
  const trimmed = name.trim();
  if (!trimmed) {
    throw new TenantAccessError('LEDGER_INVALID', 'category name is required');
  }
  const id = newId();
  try {
    await client.query(`INSERT INTO expense_categories (id, name, created_by) VALUES ($1,$2,$3)`, [
      id,
      trimmed,
      accountId,
    ]);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError('EXPENSE_CATEGORY_EXISTS', 'Category already exists');
    }
    throw err;
  }
  await audit(client, accountId, 'ledger.expense_category.create', 'expense_category', id, trimmed);
  return { id, name: trimmed };
}

async function allocateExpenseNumber(client: PoolClient): Promise<string> {
  const yearKey = String(new Date().getUTCFullYear());
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ('expense', $1, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences SET next_value = next_value + 1
     WHERE kind = 'expense' AND year_key = $1
     RETURNING next_value - 1 AS n`,
    [yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate expense number');
  return `EXP-${yearKey}-${String(n).padStart(4, '0')}`;
}

export type ExpenseNotifyTarget = {
  accountId: string;
  email: string;
  displayName: string;
  phoneE164: string | null;
};

async function listCounterpartAccounts(
  client: PoolClient,
  roleIds: string[],
  exceptAccountId: string,
): Promise<ExpenseNotifyTarget[]> {
  const rows = await client.query(
    `SELECT DISTINCT a.id, a.email_normalized, a.display_name, a.phone_e164
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE a.status = 'active'
       AND r.role_id = ANY($1::text[])
       AND a.id <> $2`,
    [roleIds, exceptAccountId],
  );
  return rows.rows.map((r) => ({
    accountId: String(r.id),
    email: String(r.email_normalized),
    displayName: String(r.display_name),
    phoneE164: r.phone_e164 == null || String(r.phone_e164).trim() === '' ? null : String(r.phone_e164),
  }));
}

export async function listExpenses(
  client: PoolClient,
  accountId: string,
  filter?: { categoryId?: string | undefined },
) {
  await requireFeeStaff(client, accountId);
  const params: string[] = [];
  let sql = `SELECT e.*, c.name AS category_name
             FROM expenses e JOIN expense_categories c ON c.id = e.category_id`;
  if (filter?.categoryId) {
    params.push(requireLedgerUuid(filter.categoryId, 'categoryId'));
    sql += ` WHERE e.category_id = $1`;
  }
  sql += ` ORDER BY e.incurred_on DESC, e.created_at DESC`;
  const rows = await client.query(sql, params);
  return rows.rows.map((r) => ({
    id: String(r.id),
    expenseNumber: String(r.expense_number),
    categoryId: String(r.category_id),
    categoryName: String(r.category_name),
    amountKobo: Number(r.amount_kobo),
    incurredOn: isoDate(r.incurred_on as Date),
    description: r.description == null ? null : String(r.description),
    status: String(r.status ?? 'approved'),
    awaitingRole: r.awaiting_role == null ? null : String(r.awaiting_role),
    submittedBy: r.submitted_by == null ? null : String(r.submitted_by),
  }));
}

export async function createExpense(
  client: PoolClient,
  accountId: string,
  input: {
    categoryId: string;
    amountKobo: number;
    incurredOn: string;
    description?: string | null | undefined;
  },
) {
  await requireFeeStaff(client, accountId);
  const actor = await discountActor(client, accountId);
  const awaitingRole = actor.admin ? 'finance' : 'school_admin';
  const notifyRoles = actor.admin ? ['bursar', 'accounts'] : ['school_admin'];
  const categoryId = requireLedgerUuid(input.categoryId, 'categoryId');
  const incurredOn = requireIsoDate(input.incurredOn, 'incurredOn');
  const amountKobo = asKobo(input.amountKobo, 'expense');
  const cat = await client.query(`SELECT id, name FROM expense_categories WHERE id = $1`, [categoryId]);
  if (!cat.rows[0]) throw new TenantAccessError('EXPENSE_CATEGORY_NOT_FOUND', 'category not found');
  const id = newId();
  await client.query('BEGIN');
  try {
    const number = await allocateExpenseNumber(client);
    await client.query(
      `INSERT INTO expenses (
         id, expense_number, category_id, amount_kobo, incurred_on, description, created_by,
         status, awaiting_role, submitted_by, submitted_at
       ) VALUES ($1,$2,$3,$4,$5::date,$6,$7,'pending_approval',$8,$7,now())`,
      [
        id,
        number,
        categoryId,
        amountKobo,
        incurredOn,
        (input.description?.trim() || '').slice(0, 500) || null,
        accountId,
        awaitingRole,
      ],
    );
    await audit(client, accountId, 'ledger.expense.create', 'expense', id, number);
    const targets = await listCounterpartAccounts(client, notifyRoles, accountId);
    const remindBody =
      awaitingRole === 'finance'
        ? `Expense ${number} was raised by school admin. Double-check and approve it in Accounts Hub before it affects net position.`
        : `Expense ${number} was raised by accounts. Approve it in Accounts Hub before it affects net position.`;
    for (const target of targets) {
      await createInAppNotification(client, {
        accountId: target.accountId,
        kind: 'system',
        title: 'Expense waiting for approval',
        body: remindBody,
        href: '/app/fees',
        sourceType: 'expense',
        sourceId: id,
      });
    }
    await client.query('COMMIT');
    return {
      id,
      expenseNumber: number,
      status: 'pending_approval' as const,
      awaitingRole,
      categoryName: String(cat.rows[0].name),
      amountKobo,
      incurredOn,
      notifyTargets: targets,
      remindBody,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function approveExpense(client: PoolClient, accountId: string, expenseIdRaw: string) {
  await requireFeeStaff(client, accountId);
  const actor = await discountActor(client, accountId);
  const expenseId = requireLedgerUuid(expenseIdRaw, 'expenseId');
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT id, status, awaiting_role, submitted_by, created_by, expense_number,
              amount_kobo, incurred_on
       FROM expenses WHERE id = $1 FOR UPDATE`,
      [expenseId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('EXPENSE_NOT_FOUND', 'expense not found');
    if (String(locked.rows[0].status) === 'approved') {
      await client.query('COMMIT');
      return { id: expenseId, status: 'approved' as const };
    }
    if (String(locked.rows[0].status) !== 'pending_approval') {
      throw new TenantAccessError('EXPENSE_STATUS_INVALID', 'only a pending expense can be approved');
    }
    const maker = String(locked.rows[0].submitted_by ?? locked.rows[0].created_by ?? '');
    if (maker === accountId) {
      throw new TenantAccessError(
        'EXPENSE_CHECKER_REQUIRED',
        'the person who raised this expense cannot approve it',
      );
    }
    const awaiting = String(locked.rows[0].awaiting_role ?? '');
    if (awaiting !== 'school_admin' && awaiting !== 'finance') {
      throw new TenantAccessError(
        'EXPENSE_STATUS_INVALID',
        'this expense is not waiting for a counterpart',
      );
    }
    if (awaiting === 'school_admin' && !actor.admin) {
      throw new TenantAccessError(
        'EXPENSE_ADMIN_REQUIRED',
        'school owner or admin must approve this expense',
      );
    }
    if (awaiting === 'finance' && !actor.finance) {
      throw new TenantAccessError(
        'EXPENSE_ACCOUNTS_REQUIRED',
        'accounts or bursar must approve this expense',
      );
    }
    await client.query(
      `UPDATE expenses
       SET status = 'approved', approved_by = $2, approved_at = now(), awaiting_role = NULL
       WHERE id = $1`,
      [expenseId, accountId],
    );
    await journalExpense(client, accountId, {
      expenseId,
      expenseNumber: String(locked.rows[0].expense_number),
      occurredOn: isoDate(locked.rows[0].incurred_on as Date),
      amountKobo: Number(locked.rows[0].amount_kobo),
    });
    await audit(client, accountId, 'ledger.expense.approve', 'expense', expenseId, 'approved');
    await client.query('COMMIT');
    return { id: expenseId, status: 'approved' as const };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export function buildExpenseCsv(
  expenses: Array<{
    expenseNumber: string;
    categoryName: string;
    amountKobo: number;
    incurredOn: string;
    description: string | null;
    status?: string;
  }>,
): string {
  const header = ['expense_number', 'category', 'incurred_on', 'amount_ngn', 'description', 'status'].join(',');
  const rows = expenses.map((x) =>
    [
      escapeCsvCell(x.expenseNumber),
      escapeCsvCell(x.categoryName),
      escapeCsvCell(x.incurredOn),
      escapeCsvCell((x.amountKobo / 100).toFixed(2)),
      escapeCsvCell(x.description ?? ''),
      escapeCsvCell(x.status ?? ''),
    ].join(','),
  );
  return `${header}\n${rows.join('\n')}\n`;
}

export async function listLedgerJournals(client: PoolClient, accountId: string) {
  await requireFeeStaff(client, accountId);
  return listJournals(client, 80);
}

export async function getLedgerJournal(client: PoolClient, accountId: string, journalId: string) {
  await requireFeeStaff(client, accountId);
  return getJournalDetail(client, requireLedgerUuid(journalId, 'journalId'));
}

export async function getAccountsHub(
  client: PoolClient,
  accountId: string,
  filter: { academicYearId: string; academicTermId: string },
) {
  await requireFeeStaff(client, accountId);
  const academicYearId = requireLedgerUuid(filter.academicYearId, 'academicYearId');
  const academicTermId = requireLedgerUuid(filter.academicTermId, 'academicTermId');
  const invoices = await client.query(
    `SELECT i.id, i.student_id, i.total_kobo, i.status, i.class_group_id, i.due_on, i.issued_at,
            cg.name AS class_name
     FROM student_invoices i
     JOIN class_groups cg ON cg.id = i.class_group_id
     WHERE i.academic_year_id = $1 AND i.academic_term_id = $2 AND i.status = 'issued'`,
    [academicYearId, academicTermId],
  );
  let invoiced = 0;
  let collected = 0;
  let unpaidInvoiceCount = 0;
  let debtorStudents = new Set<string>();
  const byClass = new Map<string, { className: string; invoiced: number; collected: number }>();
  const invoiceIds = invoices.rows.map((row) => String(row.id));
  for (const row of invoices.rows) {
    const total = Number(row.total_kobo);
    const allocated = await allocatedForInvoice(client, String(row.id));
    invoiced += total;
    collected += Math.min(allocated, total);
    const outstandingAmt = Math.max(0, total - allocated);
    if (outstandingAmt > 0) {
      unpaidInvoiceCount += 1;
      debtorStudents.add(String(row.student_id));
    }
    const classId = String(row.class_group_id);
    const bucket = byClass.get(classId) ?? {
      className: String(row.class_name),
      invoiced: 0,
      collected: 0,
    };
    bucket.invoiced += total;
    bucket.collected += Math.min(allocated, total);
    byClass.set(classId, bucket);
  }
  const term = await client.query(
    `SELECT starts_on, ends_on, name FROM academic_terms WHERE id = $1`,
    [academicTermId],
  );
  const startsOn = term.rows[0] ? isoDate(term.rows[0].starts_on as Date) : null;
  const endsOn = term.rows[0] ? isoDate(term.rows[0].ends_on as Date) : null;
  let expensesKobo = 0;
  if (startsOn && endsOn) {
    const exp = await client.query(
      `SELECT COALESCE(SUM(amount_kobo),0)::bigint AS n FROM expenses
       WHERE status = 'approved' AND incurred_on BETWEEN $1::date AND $2::date`,
      [startsOn, endsOn],
    );
    expensesKobo = Number(exp.rows[0]?.n ?? 0);
  }
  const outstanding = Math.max(0, invoiced - collected);
  const collectionRate =
    invoiced <= 0 ? 0 : Math.round((collected / invoiced) * 1000) / 10;
  const today = isoDate(new Date());
  const window = startsOn && endsOn
    ? billingWindow(startsOn, endsOn, today)
    : { weekCount: HUB_BILLING_WEEKS, currentWeek: 1, weekEnds: [] };
  const paymentRows =
    invoiceIds.length === 0
      ? { rows: [] as Array<Record<string, unknown>> }
      : await client.query(
          `SELECT a.invoice_id, a.amount_kobo, p.paid_on
           FROM payment_allocations a
           JOIN fee_payments p ON p.id = a.payment_id
           WHERE p.status = 'posted' AND a.invoice_id = ANY($1::uuid[])`,
          [invoiceIds],
        );
  const refundRows =
    invoiceIds.length === 0
      ? { rows: [] as Array<Record<string, unknown>> }
      : await client.query(
          `SELECT r.invoice_id, r.amount_kobo, r.recorded_at
           FROM payment_refunds r
           JOIN fee_payments p ON p.id = r.payment_id
           WHERE r.status = 'recorded' AND p.status = 'posted' AND r.invoice_id = ANY($1::uuid[])`,
          [invoiceIds],
        );
  const weeks = window.weekEnds.map((weekEnd, idx) => {
    let weekInvoiced = 0;
    let weekCollected = 0;
    for (const row of invoices.rows) {
      const issued = isoDate(row.issued_at as Date);
      if (issued > weekEnd) continue;
      const total = Number(row.total_kobo);
      weekInvoiced += total;
      const paid = paymentRows.rows
        .filter(
          (p) =>
            String(p.invoice_id) === String(row.id) && isoDate(p.paid_on as Date) <= weekEnd,
        )
        .reduce((sum, p) => sum + Number(p.amount_kobo), 0);
      const refunded = refundRows.rows
        .filter(
          (r) =>
            String(r.invoice_id) === String(row.id) && isoDate(r.recorded_at as Date) <= weekEnd,
        )
        .reduce((sum, r) => sum + Number(r.amount_kobo), 0);
      weekCollected += Math.min(total, Math.max(0, paid - refunded));
    }
    return {
      week: idx + 1,
      invoicedKobo: weekInvoiced,
      collectedKobo: weekCollected,
    };
  });
  return {
    termName: term.rows[0] ? String(term.rows[0].name) : '',
    startsOn,
    endsOn,
    invoicedKobo: invoiced,
    collectedKobo: collected,
    outstandingKobo: outstanding,
    expensesKobo,
    netPositionKobo: collected - expensesKobo,
    collectionRatePercent: collectionRate,
    debtorCount: debtorStudents.size,
    invoiceCount: invoices.rows.length,
    unpaidInvoiceCount,
    billingWeek: window.currentWeek,
    billingWeekCount: window.weekCount,
    weeks,
    byClass: [...byClass.values()]
      .sort((a, b) => compareClassLadderNames(a.className, b.className))
      .map((b) => ({
        className: b.className,
        invoicedKobo: b.invoiced,
        collectedKobo: b.collected,
        outstandingKobo: Math.max(0, b.invoiced - b.collected),
      })),
  };
}

export async function listDebtors(
  client: PoolClient,
  accountId: string,
  filter: { academicYearId: string; academicTermId: string },
) {
  await requireFeeStaff(client, accountId);
  const academicYearId = requireLedgerUuid(filter.academicYearId, 'academicYearId');
  const academicTermId = requireLedgerUuid(filter.academicTermId, 'academicTermId');
  const rows = await client.query(
    `SELECT DISTINCT i.student_id, sp.given_name, sp.family_name, sp.admission_number,
            sp.fee_payment_risk, cg.name AS class_name
     FROM student_invoices i
     JOIN student_profiles sp ON sp.id = i.student_id
     JOIN class_groups cg ON cg.id = i.class_group_id
     WHERE i.academic_year_id = $1 AND i.academic_term_id = $2 AND i.status = 'issued'`,
    [academicYearId, academicTermId],
  );
  const out = [];
  for (const row of rows.rows) {
    const outstanding = await studentOutstandingKobo(client, String(row.student_id));
    if (outstanding <= 0) continue;
    const snap = await client.query(
      `SELECT band, outstanding_kobo, calculation_version, as_of
       FROM debtor_risk_snapshots
       WHERE student_id = $1 AND academic_term_id = $2
       ORDER BY as_of DESC, created_at DESC LIMIT 1`,
      [row.student_id, academicTermId],
    );
    out.push({
      studentId: String(row.student_id),
      studentName: `${row.family_name}, ${row.given_name}`,
      admissionNumber: row.admission_number == null ? null : String(row.admission_number),
      className: String(row.class_name),
      outstandingKobo: outstanding,
      riskBand: snap.rows[0]
        ? String(snap.rows[0].band)
        : row.fee_payment_risk
          ? String(row.fee_payment_risk)
          : 'too_new',
    });
  }
  return out.sort((a, b) => b.outstandingKobo - a.outstandingKobo);
}

export async function rebuildDebtorRiskSnapshots(
  client: PoolClient,
  accountId: string,
  academicTermIdRaw: string,
) {
  await requireFeeStaff(client, accountId);
  const academicTermId = requireLedgerUuid(academicTermIdRaw, 'academicTermId');
  const students = await client.query(
    `SELECT DISTINCT student_id FROM student_invoices WHERE academic_term_id = $1`,
    [academicTermId],
  );
  const asOf = isoDate(new Date());
  const version = 'myskolos.debtor-risk.v1';
  let written = 0;
  for (const s of students.rows) {
    const studentId = String(s.student_id);
    const inv = await client.query(
      `SELECT id, status, total_kobo, academic_term_id FROM student_invoices WHERE student_id = $1`,
      [studentId],
    );
    const inputs = [];
    let outstanding = 0;
    let unpaid = 0;
    for (const row of inv.rows) {
      const allocated = await allocatedForInvoice(client, String(row.id));
      const total = Number(row.total_kobo);
      const settlement = settlementOf(total, allocated);
      if (String(row.status) === 'issued' && settlement !== 'paid') unpaid += 1;
      if (String(row.status) === 'issued') outstanding += Math.max(0, total - allocated);
      inputs.push({
        status: String(row.status),
        settlement,
        academicTermId: String(row.academic_term_id),
        accountStatus: settlement === 'paid' ? 'fully_paid' : 'owing',
      });
    }
    const risk = suggestFeePaymentRiskFromAccounts(inputs);
    await client.query(
      `INSERT INTO debtor_risk_snapshots (
         id, student_id, academic_term_id, as_of, calculation_version, band,
         issued_count, unpaid_count, outstanding_kobo
       ) VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9)
       ON CONFLICT (student_id, academic_term_id, as_of, calculation_version)
       DO UPDATE SET band = EXCLUDED.band, issued_count = EXCLUDED.issued_count,
                     unpaid_count = EXCLUDED.unpaid_count, outstanding_kobo = EXCLUDED.outstanding_kobo`,
      [
        newId(),
        studentId,
        academicTermId,
        asOf,
        version,
        risk.value,
        inv.rows.filter((r) => String(r.status) === 'issued').length,
        unpaid,
        outstanding,
      ],
    );
    await client.query(
      `UPDATE student_profiles SET fee_payment_risk = $2, updated_at = now() WHERE id = $1`,
      [studentId, risk.value],
    );
    written += 1;
  }
  await audit(
    client,
    accountId,
    'ledger.debtor_risk.rebuild',
    'academic_term',
    academicTermId,
    `snapshots ${written}`,
  );
  return { written, asOf, calculationVersion: version };
}

export async function createManualFinanceHold(
  client: PoolClient,
  accountId: string,
  input: { studentId: string; scope: FinanceHoldScope; reason: string },
) {
  await requireFeeStaff(client, accountId);
  const studentId = requireLedgerUuid(input.studentId, 'studentId');
  const student = await client.query(`SELECT id FROM student_profiles WHERE id = $1`, [studentId]);
  if (!student.rows[0]) throw new TenantAccessError('STUDENT_NOT_FOUND', 'student not found');
  const id = newId();
  await client.query(
    `INSERT INTO finance_holds (id, student_id, scope, source, reason, created_by)
     VALUES ($1,$2,$3,'manual',$4,$5)`,
    [id, studentId, input.scope, input.reason.trim(), accountId],
  );
  await audit(client, accountId, 'ledger.hold.create', 'finance_hold', id, input.scope);
  return { id };
}

export async function clearFinanceHold(
  client: PoolClient,
  accountId: string,
  holdId: string,
) {
  await requireFeeStaff(client, accountId);
  const id = requireLedgerUuid(holdId, 'holdId');
  const updated = await client.query(
    `UPDATE finance_holds SET cleared_at = now(), cleared_by = $2
     WHERE id = $1 AND cleared_at IS NULL RETURNING id`,
    [id, accountId],
  );
  if (!updated.rows[0]) throw new TenantAccessError('HOLD_NOT_FOUND', 'hold not found or already cleared');
  await audit(client, accountId, 'ledger.hold.clear', 'finance_hold', id, 'cleared');
  return { id };
}

export function catalogMatches(
  item: {
    grade_level_id: string | null;
    class_arm_id: string | null;
    academic_year_id: string | null;
    academic_term_id: string | null;
    active: boolean;
  },
  ctx: {
    gradeLevelId: string;
    classArmId: string | null;
    academicYearId: string;
    academicTermId: string;
  },
): boolean {
  if (!item.active) return false;
  if (item.academic_year_id && item.academic_year_id !== ctx.academicYearId) return false;
  if (item.academic_term_id && item.academic_term_id !== ctx.academicTermId) return false;
  if (item.grade_level_id && item.grade_level_id !== ctx.gradeLevelId) return false;
  if (item.class_arm_id && item.class_arm_id !== ctx.classArmId) return false;
  return true;
}

export async function previewCatalogGeneration(
  client: PoolClient,
  accountId: string,
  input: {
    academicYearId: string;
    academicTermId: string;
    classGroupId: string;
    dueOn?: string | null | undefined;
  },
) {
  await requireFeeStaff(client, accountId);
  const academicYearId = requireLedgerUuid(input.academicYearId, 'academicYearId');
  const academicTermId = requireLedgerUuid(input.academicTermId, 'academicTermId');
  const classGroupId = requireLedgerUuid(input.classGroupId, 'classGroupId');
  const klass = await client.query(
    `SELECT id, name, academic_year_id, grade_level_id FROM class_groups WHERE id = $1`,
    [classGroupId],
  );
  if (!klass.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found');
  if (String(klass.rows[0].academic_year_id) !== academicYearId) {
    throw new TenantAccessError('FEE_SCOPE_INVALID', 'class is not in that academic year');
  }
  const gradeLevelId = String(klass.rows[0].grade_level_id);
  const className = String(klass.rows[0].name);
  const term = await client.query(
    `SELECT id, name, ends_on, academic_year_id FROM academic_terms WHERE id = $1`,
    [academicTermId],
  );
  if (!term.rows[0]) throw new TenantAccessError('TERM_NOT_FOUND', 'term not found');
  if (String(term.rows[0].academic_year_id) !== academicYearId) {
    throw new TenantAccessError('FEE_SCOPE_INVALID', 'term is not in that academic year');
  }
  const dueOn = input.dueOn
    ? requireIsoDate(input.dueOn, 'dueOn')
    : isoDate(term.rows[0].ends_on as Date);
  const catalog = await client.query(
    `SELECT id, category_id, name, amount_kobo, grade_level_id, class_arm_id,
            academic_year_id, academic_term_id, active
     FROM fee_catalog_items WHERE active = TRUE`,
  );
  const classItems = catalog.rows.filter((row) =>
    catalogMatches(row as never, {
      gradeLevelId,
      classArmId: null,
      academicYearId,
      academicTermId,
    }),
  );
  if (classItems.length === 0) {
    throw new TenantAccessError(
      'CATALOG_EMPTY',
      'No catalog items apply to this class and term. Add items in Fee catalog first.',
    );
  }
  const grossKobo = classItems.reduce((sum, i) => sum + Number(i.amount_kobo), 0);
  const scheduleName = `Catalog · ${className} · ${String(term.rows[0].name)}`;
  const existing = await client.query(
    `SELECT id FROM fee_schedules
     WHERE class_group_id = $1 AND academic_term_id = $2 AND lower(name) = lower($3)`,
    [classGroupId, academicTermId, scheduleName],
  );
  const scheduleId = existing.rows[0] ? String(existing.rows[0].id) : null;
  const catalogCategoryIds = new Set(classItems.map((i) => String(i.category_id)));
  const catalogItemIds = new Set(classItems.map((i) => String(i.id)));
  const roster = await client.query(
    `SELECT e.student_id, sp.given_name, sp.family_name, sp.admission_number
     FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     WHERE e.class_group_id = $1 AND e.academic_year_id = $2
       AND e.status = 'enrolled' AND sp.status = 'active'
     ORDER BY sp.family_name, sp.given_name`,
    [classGroupId, academicYearId],
  );
  const today = isoDate(new Date());
  const students = [];
  let wouldCreate = 0;
  let wouldSkip = 0;
  let pendingChargeCount = 0;
  for (const row of roster.rows) {
    const studentId = String(row.student_id);
    let alreadyInvoiced = false;
    if (scheduleId) {
      const inv = await client.query(
        `SELECT id FROM student_invoices
         WHERE student_id = $1 AND fee_schedule_id = $2 AND status = 'issued' AND invoice_kind = 'term'`,
        [studentId, scheduleId],
      );
      alreadyInvoiced = Boolean(inv.rows[0]);
    }
    const rules = await client.query(
      `SELECT * FROM student_fee_discount_rules
       WHERE student_id = $1 AND active = TRUE AND status = 'approved'
         AND starts_on <= $2::date AND ends_on >= $2::date
       ORDER BY created_at ASC`,
      [studentId, today],
    );
    const rule = rules.rows.find((r) => {
      if (String(r.target_kind) === 'category') {
        return catalogCategoryIds.has(String(r.fee_category_id));
      }
      return catalogItemIds.has(String(r.fee_catalog_item_id));
    });
    let discountKobo = 0;
    let discountReason: string | null = null;
    if (rule) {
      try {
        discountKobo = discountKoboFromStandingRule(
          grossKobo,
          String(rule.kind),
          Number(rule.basis_value),
        );
        discountReason = String(rule.reason);
      } catch {
        discountKobo = 0;
      }
    }
    const pending = await client.query(
      `SELECT COALESCE(SUM(amount_kobo),0)::bigint AS n FROM student_charges
       WHERE student_id = $1 AND academic_term_id = $2 AND class_group_id = $3 AND status = 'pending'`,
      [studentId, academicTermId, classGroupId],
    );
    const pendingChargesKobo = Number(pending.rows[0]?.n ?? 0);
    if (pendingChargesKobo > 0) pendingChargeCount += 1;
    if (alreadyInvoiced) wouldSkip += 1;
    else wouldCreate += 1;
    students.push({
      studentId,
      studentName: `${row.family_name}, ${row.given_name}`,
      admissionNumber: row.admission_number == null ? null : String(row.admission_number),
      alreadyInvoiced,
      grossKobo,
      discountKobo,
      totalKobo: Math.max(0, grossKobo - discountKobo),
      discountReason,
      pendingChargesKobo,
    });
  }
  return {
    className,
    termName: String(term.rows[0].name),
    dueOn,
    items: classItems.map((i) => ({
      name: String(i.name),
      amountKobo: Number(i.amount_kobo),
    })),
    grossKobo,
    wouldCreate,
    wouldSkip,
    pendingChargeCount,
    students,
  };
}

export async function generateFromCatalog(
  client: PoolClient,
  accountId: string,
  input: {
    academicYearId: string;
    academicTermId: string;
    classGroupId: string;
    dueOn?: string | null | undefined;
  },
) {
  const { requireFeeInvoiceCreator } = await import('./fee-sod.js');
  await requireFeeInvoiceCreator(client, accountId);
  const academicYearId = requireLedgerUuid(input.academicYearId, 'academicYearId');
  const academicTermId = requireLedgerUuid(input.academicTermId, 'academicTermId');
  const classGroupId = requireLedgerUuid(input.classGroupId, 'classGroupId');
  const klass = await client.query(
    `SELECT id, name, academic_year_id, grade_level_id FROM class_groups WHERE id = $1`,
    [classGroupId],
  );
  if (!klass.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found');
  if (String(klass.rows[0].academic_year_id) !== academicYearId) {
    throw new TenantAccessError('FEE_SCOPE_INVALID', 'class is not in that academic year');
  }
  const gradeLevelId = String(klass.rows[0].grade_level_id);
  const className = String(klass.rows[0].name);
  const term = await client.query(
    `SELECT id, name, ends_on, academic_year_id FROM academic_terms WHERE id = $1`,
    [academicTermId],
  );
  if (!term.rows[0]) throw new TenantAccessError('TERM_NOT_FOUND', 'term not found');
  if (String(term.rows[0].academic_year_id) !== academicYearId) {
    throw new TenantAccessError('FEE_SCOPE_INVALID', 'term is not in that academic year');
  }
  const dueOn = input.dueOn
    ? requireIsoDate(input.dueOn, 'dueOn')
    : isoDate(term.rows[0].ends_on as Date);
  const catalog = await client.query(
    `SELECT id, category_id, name, amount_kobo, grade_level_id, class_arm_id,
            academic_year_id, academic_term_id, active
     FROM fee_catalog_items WHERE active = TRUE`,
  );
  const classItems = catalog.rows.filter((row) =>
    catalogMatches(row as never, {
      gradeLevelId,
      classArmId: null,
      academicYearId,
      academicTermId,
    }),
  );
  if (classItems.length === 0) {
    throw new TenantAccessError(
      'CATALOG_EMPTY',
      'No catalog items apply to this class and term. Add items in Fee catalog first.',
    );
  }

  const scheduleName = `Catalog · ${className} · ${String(term.rows[0].name)}`;
  let scheduleId: string;
  const existing = await client.query(
    `SELECT id, status FROM fee_schedules
     WHERE class_group_id = $1 AND academic_term_id = $2 AND lower(name) = lower($3)`,
    [classGroupId, academicTermId, scheduleName],
  );
  if (existing.rows[0]) {
    scheduleId = String(existing.rows[0].id);
    if (String(existing.rows[0].status) !== 'active') {
      throw new TenantAccessError(
        'FEE_STATUS_INVALID',
        'the catalog schedule for this class is not active',
      );
    }
  } else {
    scheduleId = newId();
    try {
    await client.query(
      `INSERT INTO fee_schedules (
         id, name, academic_year_id, academic_term_id, class_group_id, due_on, status, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6::date,'active',$7)`,
      [
        scheduleId,
        scheduleName,
        academicYearId,
        academicTermId,
        classGroupId,
        dueOn,
        accountId,
      ],
    );
    let n = 0;
    for (const item of classItems) {
      n += 1;
      await client.query(
        `INSERT INTO fee_items (id, fee_schedule_id, code, description, quantity, unit_price_kobo)
         VALUES ($1,$2,$3,$4,1,$5)`,
        [
          newId(),
          scheduleId,
          `CAT${String(n).padStart(2, '0')}`,
          String(item.name).slice(0, 200),
          asKobo(Number(item.amount_kobo), 'catalog amount'),
        ],
      );
    }
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        const raced = await client.query(
          `SELECT id, status FROM fee_schedules
           WHERE class_group_id = $1 AND academic_term_id = $2 AND lower(name) = lower($3)`,
          [classGroupId, academicTermId, scheduleName],
        );
        if (!raced.rows[0]) throw err;
        if (String(raced.rows[0].status) !== 'active') {
          throw new TenantAccessError(
            'FEE_STATUS_INVALID',
            'the catalog schedule for this class is not active',
          );
        }
        scheduleId = String(raced.rows[0].id);
      } else {
        throw err;
      }
    }
  }

  const catalogCategoryIds = new Set(classItems.map((i) => String(i.category_id)));
  const catalogItemIds = new Set(classItems.map((i) => String(i.id)));
  const roster = await client.query(
    `SELECT e.student_id FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     WHERE e.class_group_id = $1 AND e.academic_year_id = $2
       AND e.status = 'enrolled' AND sp.status = 'active'`,
    [classGroupId, academicYearId],
  );
  const discounts = [];
  const today = isoDate(new Date());
  for (const row of roster.rows) {
    const studentId = String(row.student_id);
    const rules = await client.query(
      `SELECT * FROM student_fee_discount_rules
       WHERE student_id = $1 AND active = TRUE AND status = 'approved'
         AND starts_on <= $2::date AND ends_on >= $2::date
       ORDER BY created_at ASC`,
      [studentId, today],
    );
    const rule = rules.rows.find((r) => {
      if (String(r.target_kind) === 'category') {
        return catalogCategoryIds.has(String(r.fee_category_id));
      }
      return catalogItemIds.has(String(r.fee_catalog_item_id));
    });
    if (rule) {
      try {
        const gross = Math.max(
          1,
          classItems.reduce((sum, i) => sum + Number(i.amount_kobo), 0),
        );
        discountKoboFromStandingRule(gross, String(rule.kind), Number(rule.basis_value));
        const frozen = freezeDiscountPayload(String(rule.kind), Number(rule.basis_value));
        discounts.push({
          studentId,
          kind: frozen.kind,
          value: frozen.value,
          reason: String(rule.reason),
        });
      } catch {
        /* skip a standing rule that cannot freeze onto this catalog gross */
      }
    }
  }

  const generated = await generateInvoices(client, accountId, {
    feeScheduleId: scheduleId,
    discounts,
  });

  const pendingCharges = await client.query(
    `SELECT * FROM student_charges
     WHERE academic_term_id = $1 AND class_group_id = $2 AND status = 'pending'`,
    [academicTermId, classGroupId],
  );
  const yearStart = await client.query(`SELECT starts_on FROM academic_years WHERE id = $1`, [
    academicYearId,
  ]);
  const yk = yearStart.rows[0]
    ? isoDate(yearStart.rows[0].starts_on as Date).slice(0, 4)
    : String(new Date().getUTCFullYear());
  const createdTermInvoiceIds = new Set(
    generated.outcomes
      .filter((o) => o.status === 'created' && o.invoiceId)
      .map((o) => String(o.invoiceId)),
  );
  for (const charge of pendingCharges.rows) {
    const studentId = String(charge.student_id);
    await client.query('BEGIN');
    try {
      const claimed = await client.query(
        `UPDATE student_charges SET status = 'invoiced', invoiced_at = now()
         WHERE id = $1 AND status = 'pending' RETURNING *`,
        [charge.id],
      );
      if (!claimed.rows[0]) {
        await client.query('COMMIT');
        continue;
      }
      const termIssued = await client.query(
        `SELECT id, invoice_number, due_on, issued_at FROM student_invoices
         WHERE student_id = $1 AND fee_schedule_id = $2 AND status = 'issued' AND invoice_kind = 'term'
         LIMIT 1`,
        [studentId, scheduleId],
      );
      if (!termIssued.rows[0]) {
        await client.query('ROLLBACK');
        continue;
      }
      const termInvoiceId = String(termIssued.rows[0].id);
      const amount = asKobo(Number(charge.amount_kobo), 'charge');
      if (createdTermInvoiceIds.has(termInvoiceId)) {
        await client.query(
          `INSERT INTO invoice_lines (
             id, invoice_id, fee_item_id, code, description, quantity, unit_price_kobo, line_total_kobo
           ) VALUES ($1,$2,NULL,$3,$4,1,$5,$5)`,
          [newId(), termInvoiceId, 'CHARGE', String(charge.name).slice(0, 200), amount],
        );
        await client.query(
          `UPDATE student_invoices
              SET gross_kobo = gross_kobo + $2,
                  total_kobo = total_kobo + $2
            WHERE id = $1`,
          [termInvoiceId, amount],
        );
        await client.query(`UPDATE student_charges SET invoice_id = $2 WHERE id = $1`, [
          charge.id,
          termInvoiceId,
        ]);
        const occurred = isoDate(
          (termIssued.rows[0].issued_at as Date | string | null) ??
            (termIssued.rows[0].due_on as Date | string),
        );
        await journalInvoiceIssue(client, accountId, {
          invoiceId: termInvoiceId,
          invoiceNumber: String(termIssued.rows[0].invoice_number),
          occurredOn: occurred,
          grossKobo: amount,
          discountKobo: 0,
          totalKobo: amount,
        });
        await client.query('COMMIT');
        continue;
      }
      const enrolment = await client.query(
        `SELECT id FROM student_enrolments
         WHERE student_id = $1 AND class_group_id = $2 AND academic_year_id = $3 AND status = 'enrolled'
         LIMIT 1`,
        [studentId, classGroupId, academicYearId],
      );
      if (!enrolment.rows[0]) {
        await client.query('ROLLBACK');
        continue;
      }
      await client.query(
        `INSERT INTO identifier_sequences (kind, year_key, next_value)
         VALUES ('invoice', $1, 1) ON CONFLICT (kind, year_key) DO NOTHING`,
        [yk],
      );
      const num = await client.query<{ n: number }>(
        `UPDATE identifier_sequences SET next_value = next_value + 1
         WHERE kind = 'invoice' AND year_key = $1 RETURNING next_value - 1 AS n`,
        [yk],
      );
      const invoiceNumber = `INV-${yk}-${String(num.rows[0]?.n ?? 1).padStart(4, '0')}`;
      const suppId = newId();
      await client.query(
        `INSERT INTO student_invoices (
           id, invoice_number, student_id, enrolment_id, class_group_id,
           academic_year_id, academic_term_id, fee_schedule_id, currency, due_on,
           gross_kobo, discount_kobo, total_kobo, issued_by, invoice_kind
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11,0,$11,$12,'supplementary')`,
        [
          suppId,
          invoiceNumber,
          studentId,
          enrolment.rows[0].id,
          classGroupId,
          academicYearId,
          academicTermId,
          scheduleId,
          FEE_CURRENCY,
          dueOn,
          amount,
          accountId,
        ],
      );
      await client.query(
        `INSERT INTO invoice_lines (
           id, invoice_id, fee_item_id, code, description, quantity, unit_price_kobo, line_total_kobo
         ) VALUES ($1,$2,NULL,$3,$4,1,$5,$5)`,
        [newId(), suppId, 'CHARGE', String(charge.name).slice(0, 200), amount],
      );
      await client.query(
        `UPDATE student_charges SET invoice_id = $2 WHERE id = $1`,
        [charge.id, suppId],
      );
      await journalInvoiceIssue(client, accountId, {
        invoiceId: suppId,
        invoiceNumber,
        occurredOn: dueOn,
        grossKobo: amount,
        discountKobo: 0,
        totalKobo: amount,
      });
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
  }

  await rebuildDebtorRiskSnapshots(client, accountId, academicTermId);
  return generated;
}

export async function sendBatchReminders(
  client: PoolClient,
  accountId: string,
  filter: { academicYearId: string; academicTermId: string },
) {
  await requireFeeStaff(client, accountId);
  const academicYearId = requireLedgerUuid(filter.academicYearId, 'academicYearId');
  const academicTermId = requireLedgerUuid(filter.academicTermId, 'academicTermId');
  const invoices = await client.query(
    `SELECT i.id, i.student_id, i.invoice_number, i.total_kobo, i.due_on
     FROM student_invoices i
     WHERE i.academic_year_id = $1 AND i.academic_term_id = $2 AND i.status = 'issued'`,
    [academicYearId, academicTermId],
  );
  let sent = 0;
  let skipped = 0;
  for (const inv of invoices.rows) {
    if (sent >= MAX_REMINDERS_PER_BATCH) {
      skipped += 1;
      continue;
    }
    const outstanding =
      Number(inv.total_kobo) - (await allocatedForInvoice(client, String(inv.id)));
    if (outstanding <= 0) continue;
    const recipients = await client.query(
      `SELECT DISTINCT g.account_id
       FROM student_guardian_links l
       JOIN guardians g ON g.id = l.guardian_id
       WHERE l.student_id = $1 AND g.account_id IS NOT NULL
       UNION
       SELECT sp.account_id
       FROM student_profiles sp
       WHERE sp.id = $1 AND sp.account_id IS NOT NULL`,
      [inv.student_id],
    );
    const due = isoDate(inv.due_on as Date);
    const naira = (outstanding / 100).toFixed(2);
    const body = `Invoice ${inv.invoice_number} has an outstanding balance of NGN ${naira}. Due ${due}.`;
    for (const rec of recipients.rows) {
      if (sent >= MAX_REMINDERS_PER_BATCH) break;
      const recipientId = rec.account_id == null ? null : String(rec.account_id);
      if (!recipientId) continue;
      try {
        await client.query(
          `INSERT INTO fee_reminder_dispatches (
             id, academic_year_id, academic_term_id, student_id, invoice_id,
             channel, recipient_account_id, sent_by
           ) VALUES ($1,$2,$3,$4,$5,'in_app',$6,$7)`,
          [
            newId(),
            academicYearId,
            academicTermId,
            inv.student_id,
            inv.id,
            recipientId,
            accountId,
          ],
        );
      } catch (err) {
        if ((err as { code?: string }).code === '23505') {
          skipped += 1;
          continue;
        }
        throw err;
      }
      await createInAppNotification(client, {
        accountId: recipientId,
        kind: 'system',
        title: 'Fee reminder',
        body,
        href: '/app/portal',
        sourceType: 'student_invoice',
        sourceId: String(inv.id),
      });
      sent += 1;
    }
  }
  await audit(
    client,
    accountId,
    'ledger.reminder.batch',
    'academic_term',
    academicTermId,
    `sent ${sent}`,
  );
  return { sent, skipped };
}

export type { FeePaymentRiskValue };
