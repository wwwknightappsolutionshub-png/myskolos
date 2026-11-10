import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_KOBO = 100_000_000_000;

function isoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function requireNote(value: string, field: string, min: number): string {
  const note = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 400);
  if (note.length < min) {
    throw new TenantAccessError('VALIDATION_ERROR', `${field} must be at least ${min} characters`);
  }
  return note;
}

function asKobo(value: unknown, field: string, allowNegative = false): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || !Number.isSafeInteger(n) || n > MAX_KOBO) {
    throw new TenantAccessError('MONEY_INVALID', `${field} must be integer kobo`);
  }
  if (allowNegative) {
    if (n < -MAX_KOBO) throw new TenantAccessError('MONEY_INVALID', `${field} is out of range`);
  } else if (n < 0) {
    throw new TenantAccessError('MONEY_INVALID', `${field} must be integer kobo`);
  }
  return n;
}

async function requireLedgerStaff(client: PoolClient, accountId: string): Promise<void> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const bursar = await accountHasRole(client, accountId, 'bursar');
  const accounts = await accountHasRole(client, accountId, 'accounts');
  if (!admin && !bursar && !accounts) {
    throw new TenantAccessError(
      'FEE_ADMIN_REQUIRED',
      'Accounts & Ledger operations require school_admin, bursar, or accounts',
    );
  }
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
    [newId(), accountId, action, entityType, entityId, summary.slice(0, 240)],
  );
}

export type AccountingPeriod = {
  id: string;
  academicTermId: string;
  termName: string;
  yearName: string;
  startsOn: string;
  endsOn: string;
  status: 'open' | 'locked';
  lockedAt: string | null;
  lockedBy: string | null;
};

export type TrialBalanceRow = {
  accountCode: string;
  accountName: string;
  debitKobo: number;
  creditKobo: number;
  netKobo: number;
};

function mapPeriod(r: Record<string, unknown>): AccountingPeriod {
  return {
    id: String(r.id),
    academicTermId: String(r.academic_term_id),
    termName: String(r.term_name),
    yearName: String(r.year_name),
    startsOn: isoDate(r.starts_on as Date | string),
    endsOn: isoDate(r.ends_on as Date | string),
    status: r.status === 'locked' ? 'locked' : 'open',
    lockedAt: r.locked_at ? String(r.locked_at) : null,
    lockedBy: r.locked_by ? String(r.locked_by) : null,
  };
}

export async function ensureAccountingPeriods(client: PoolClient): Promise<void> {
  await client.query(
    `INSERT INTO accounting_periods (id, academic_term_id, status)
     SELECT gen_random_uuid(), t.id, 'open'
     FROM academic_terms t
     WHERE NOT EXISTS (
       SELECT 1 FROM accounting_periods p WHERE p.academic_term_id = t.id
     )`,
  );
}

export async function listAccountingPeriods(
  client: PoolClient,
  accountId: string,
): Promise<AccountingPeriod[]> {
  await requireLedgerStaff(client, accountId);
  await ensureAccountingPeriods(client);
  const result = await client.query(
    `SELECT p.id, p.academic_term_id, p.status, p.locked_at, p.locked_by,
            t.name AS term_name, t.starts_on, t.ends_on, y.name AS year_name
     FROM accounting_periods p
     JOIN academic_terms t ON t.id = p.academic_term_id
     JOIN academic_years y ON y.id = t.academic_year_id
     ORDER BY t.starts_on DESC, t.sequence_no DESC`,
  );
  return result.rows.map((r) => mapPeriod(r as Record<string, unknown>));
}

export async function assertOpenAccountingPeriod(
  client: PoolClient,
  occurredOn: string,
): Promise<void> {
  const day = String(occurredOn ?? '').trim();
  if (!ISO_DATE_RE.test(day)) {
    throw new TenantAccessError('LEDGER_INVALID', 'occurredOn must be YYYY-MM-DD');
  }
  const locked = await client.query(
    `SELECT t.name
     FROM accounting_periods p
     JOIN academic_terms t ON t.id = p.academic_term_id
     WHERE p.status = 'locked'
       AND $1::date BETWEEN t.starts_on AND t.ends_on
     LIMIT 1`,
    [day],
  );
  if (locked.rows[0]) {
    throw new TenantAccessError(
      'PERIOD_LOCKED',
      `Accounting period ${String(locked.rows[0].name)} is locked; new journals are refused`,
    );
  }
}

export async function lockAccountingPeriod(
  client: PoolClient,
  accountId: string,
  academicTermId: string,
): Promise<AccountingPeriod> {
  await requireLedgerStaff(client, accountId);
  await ensureAccountingPeriods(client);
  const termId = requireUuid(academicTermId, 'academicTermId');
  const updated = await client.query(
    `UPDATE accounting_periods
     SET status = 'locked', locked_at = now(), locked_by = $2, reopened_at = NULL, reopened_by = NULL
     WHERE academic_term_id = $1 AND status = 'open'
     RETURNING id`,
    [termId, accountId],
  );
  if (!updated.rows[0]) {
    const exists = await client.query(
      `SELECT status FROM accounting_periods WHERE academic_term_id = $1`,
      [termId],
    );
    if (!exists.rows[0]) throw new TenantAccessError('PERIOD_NOT_FOUND', 'No accounting period for that term');
    throw new TenantAccessError('PERIOD_ALREADY_LOCKED', 'That period is already locked');
  }
  await audit(client, accountId, 'accounting.period.lock', 'accounting_period', String(updated.rows[0].id), 'locked');
  const list = await listAccountingPeriods(client, accountId);
  const row = list.find((p) => p.academicTermId === termId);
  if (!row) throw new TenantAccessError('PERIOD_NOT_FOUND', 'Period missing after lock');
  return row;
}

export async function reopenAccountingPeriod(
  client: PoolClient,
  accountId: string,
  academicTermId: string,
  reason: string,
): Promise<AccountingPeriod> {
  await requireLedgerStaff(client, accountId);
  const termId = requireUuid(academicTermId, 'academicTermId');
  const note = requireNote(reason, 'reason', 8);
  const updated = await client.query(
    `UPDATE accounting_periods
     SET status = 'open', locked_at = NULL, locked_by = NULL,
         reopened_at = now(), reopened_by = $2, reopen_reason = $3
     WHERE academic_term_id = $1 AND status = 'locked'
     RETURNING id`,
    [termId, accountId, note],
  );
  if (!updated.rows[0]) {
    throw new TenantAccessError('PERIOD_NOT_LOCKED', 'Only a locked period can be reopened');
  }
  await audit(
    client,
    accountId,
    'accounting.period.reopen',
    'accounting_period',
    String(updated.rows[0].id),
    note.slice(0, 120),
  );
  const list = await listAccountingPeriods(client, accountId);
  const row = list.find((p) => p.academicTermId === termId);
  if (!row) throw new TenantAccessError('PERIOD_NOT_FOUND', 'Period missing after reopen');
  return row;
}

export async function trialBalanceForRange(
  client: PoolClient,
  accountId: string,
  fromOn: string,
  toOn: string,
): Promise<{ fromOn: string; toOn: string; rows: TrialBalanceRow[]; debitKobo: number; creditKobo: number }> {
  await requireLedgerStaff(client, accountId);
  const from = String(fromOn ?? '').trim();
  const to = String(toOn ?? '').trim();
  if (!ISO_DATE_RE.test(from) || !ISO_DATE_RE.test(to) || from > to) {
    throw new TenantAccessError('VALIDATION_ERROR', 'fromOn and toOn must be YYYY-MM-DD with fromOn ≤ toOn');
  }
  const result = await client.query(
    `SELECT l.account_code,
            MAX(l.account_name) AS account_name,
            COALESCE(SUM(l.debit_kobo), 0)::bigint AS debit_kobo,
            COALESCE(SUM(l.credit_kobo), 0)::bigint AS credit_kobo
     FROM ledger_journal_lines l
     JOIN ledger_journals j ON j.id = l.journal_id
     WHERE j.occurred_on BETWEEN $1::date AND $2::date
     GROUP BY l.account_code
     ORDER BY l.account_code`,
    [from, to],
  );
  const rows: TrialBalanceRow[] = result.rows.map((r) => {
    const debitKobo = Number(r.debit_kobo);
    const creditKobo = Number(r.credit_kobo);
    return {
      accountCode: String(r.account_code),
      accountName: String(r.account_name),
      debitKobo,
      creditKobo,
      netKobo: debitKobo - creditKobo,
    };
  });
  return {
    fromOn: from,
    toOn: to,
    rows,
    debitKobo: rows.reduce((s, r) => s + r.debitKobo, 0),
    creditKobo: rows.reduce((s, r) => s + r.creditKobo, 0),
  };
}

export async function trialBalanceForTerm(
  client: PoolClient,
  accountId: string,
  academicTermId: string,
): Promise<{
  academicTermId: string;
  fromOn: string;
  toOn: string;
  rows: TrialBalanceRow[];
  debitKobo: number;
  creditKobo: number;
}> {
  const termId = requireUuid(academicTermId, 'academicTermId');
  const term = await client.query(
    `SELECT starts_on, ends_on FROM academic_terms WHERE id = $1`,
    [termId],
  );
  if (!term.rows[0]) throw new TenantAccessError('PERIOD_NOT_FOUND', 'Academic term not found');
  const fromOn = isoDate(term.rows[0].starts_on as Date | string);
  const toOn = isoDate(term.rows[0].ends_on as Date | string);
  const balance = await trialBalanceForRange(client, accountId, fromOn, toOn);
  return { academicTermId: termId, ...balance };
}

async function bookBalanceForTerm(
  client: PoolClient,
  academicTermId: string,
  accountCode: string,
): Promise<number> {
  const term = await client.query(
    `SELECT starts_on, ends_on FROM academic_terms WHERE id = $1`,
    [academicTermId],
  );
  if (!term.rows[0]) throw new TenantAccessError('PERIOD_NOT_FOUND', 'Academic term not found');
  const bal = await client.query(
    `SELECT COALESCE(SUM(l.debit_kobo - l.credit_kobo), 0)::bigint AS net
     FROM ledger_journal_lines l
     JOIN ledger_journals j ON j.id = l.journal_id
     WHERE l.account_code = $1
       AND j.occurred_on BETWEEN $2::date AND $3::date`,
    [accountCode, term.rows[0].starts_on, term.rows[0].ends_on],
  );
  return Number(bal.rows[0]?.net ?? 0);
}

export type CashbookReconciliation = {
  id: string;
  academicTermId: string;
  accountCode: string;
  statementRef: string;
  statementClosingKobo: number;
  bookClosingKobo: number;
  differenceKobo: number;
  status: 'draft' | 'submitted' | 'reviewed' | 'rejected';
  preparedBy: string;
  reviewedBy: string | null;
};

function mapCashbook(r: Record<string, unknown>): CashbookReconciliation {
  const statementClosingKobo = Number(r.statement_closing_kobo);
  const bookClosingKobo = Number(r.book_closing_kobo);
  return {
    id: String(r.id),
    academicTermId: String(r.academic_term_id),
    accountCode: String(r.account_code),
    statementRef: String(r.statement_ref),
    statementClosingKobo,
    bookClosingKobo,
    differenceKobo: statementClosingKobo - bookClosingKobo,
    status: String(r.status) as CashbookReconciliation['status'],
    preparedBy: String(r.prepared_by),
    reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
  };
}

export async function listCashbookReconciliations(
  client: PoolClient,
  accountId: string,
  academicTermId?: string,
): Promise<CashbookReconciliation[]> {
  await requireLedgerStaff(client, accountId);
  const params: string[] = [];
  let sql = `SELECT * FROM cashbook_reconciliations`;
  if (academicTermId) {
    params.push(requireUuid(academicTermId, 'academicTermId'));
    sql += ` WHERE academic_term_id = $1`;
  }
  sql += ` ORDER BY created_at DESC`;
  const result = await client.query(sql, params);
  return result.rows.map((r) => mapCashbook(r as Record<string, unknown>));
}

export async function createCashbookReconciliation(
  client: PoolClient,
  accountId: string,
  input: { academicTermId: string; accountCode?: string; statementRef: string; statementClosingKobo: number },
): Promise<CashbookReconciliation> {
  await requireLedgerStaff(client, accountId);
  const termId = requireUuid(input.academicTermId, 'academicTermId');
  const code = String(input.accountCode ?? '1000').trim();
  const chart = await client.query(`SELECT code FROM chart_of_accounts WHERE code = $1`, [code]);
  if (!chart.rows[0]) throw new TenantAccessError('CHART_ACCOUNT_MISSING', 'Cashbook account is not on the chart');
  const statementRef = requireNote(input.statementRef, 'statementRef', 3).slice(0, 80);
  const statementClosingKobo = asKobo(input.statementClosingKobo, 'statementClosingKobo');
  const bookClosingKobo = await bookBalanceForTerm(client, termId, code);
  const id = newId();
  await client.query(
    `INSERT INTO cashbook_reconciliations (
       id, academic_term_id, account_code, statement_ref, statement_closing_kobo,
       book_closing_kobo, status, prepared_by
     ) VALUES ($1,$2,$3,$4,$5,$6,'draft',$7)`,
    [id, termId, code, statementRef, statementClosingKobo, bookClosingKobo, accountId],
  );
  await audit(client, accountId, 'accounting.cashbook.create', 'cashbook_reconciliation', id, statementRef);
  const row = await client.query(`SELECT * FROM cashbook_reconciliations WHERE id = $1`, [id]);
  return mapCashbook(row.rows[0] as Record<string, unknown>);
}

export async function submitCashbookReconciliation(
  client: PoolClient,
  accountId: string,
  reconId: string,
): Promise<CashbookReconciliation> {
  await requireLedgerStaff(client, accountId);
  const id = requireUuid(reconId, 'reconId');
  const existing = await client.query(`SELECT * FROM cashbook_reconciliations WHERE id = $1`, [id]);
  if (!existing.rows[0]) throw new TenantAccessError('CASHBOOK_NOT_FOUND', 'Cashbook row not found');
  if (String(existing.rows[0].status) !== 'draft') {
    throw new TenantAccessError('CASHBOOK_STATUS', 'Only a draft cashbook can be submitted');
  }
  if (String(existing.rows[0].prepared_by) !== accountId) {
    throw new TenantAccessError('CASHBOOK_OWNER', 'Only the preparer can submit this cashbook');
  }
  const book = await bookBalanceForTerm(
    client,
    String(existing.rows[0].academic_term_id),
    String(existing.rows[0].account_code),
  );
  await client.query(
    `UPDATE cashbook_reconciliations
     SET status = 'submitted', submitted_at = now(), book_closing_kobo = $2
     WHERE id = $1`,
    [id, book],
  );
  await audit(client, accountId, 'accounting.cashbook.submit', 'cashbook_reconciliation', id, 'submitted');
  const row = await client.query(`SELECT * FROM cashbook_reconciliations WHERE id = $1`, [id]);
  return mapCashbook(row.rows[0] as Record<string, unknown>);
}

export async function reviewCashbookReconciliation(
  client: PoolClient,
  accountId: string,
  reconId: string,
  decision: 'reviewed' | 'rejected',
  note: string,
): Promise<CashbookReconciliation> {
  await requireLedgerStaff(client, accountId);
  const id = requireUuid(reconId, 'reconId');
  const reviewNote = requireNote(note, 'reviewNote', 3);
  const existing = await client.query(`SELECT * FROM cashbook_reconciliations WHERE id = $1`, [id]);
  if (!existing.rows[0]) throw new TenantAccessError('CASHBOOK_NOT_FOUND', 'Cashbook row not found');
  if (String(existing.rows[0].status) !== 'submitted') {
    throw new TenantAccessError('CASHBOOK_STATUS', 'Only a submitted cashbook can be reviewed');
  }
  if (String(existing.rows[0].prepared_by) === accountId) {
    throw new TenantAccessError(
      'CASHBOOK_REVIEWER_SAME',
      'A different staff member must review the cashbook',
    );
  }
  await client.query(
    `UPDATE cashbook_reconciliations
     SET status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4
     WHERE id = $1`,
    [id, decision, accountId, reviewNote],
  );
  await audit(client, accountId, 'accounting.cashbook.review', 'cashbook_reconciliation', id, decision);
  const row = await client.query(`SELECT * FROM cashbook_reconciliations WHERE id = $1`, [id]);
  return mapCashbook(row.rows[0] as Record<string, unknown>);
}

export type DeletionRequest = {
  id: string;
  requesterAccountId: string;
  requestKind: 'own_login' | 'linked_child' | 'staff_record';
  subjectNote: string;
  status: 'pending' | 'recorded' | 'declined';
  createdAt: string;
  reviewedAt: string | null;
};

function mapDeletion(r: Record<string, unknown>): DeletionRequest {
  return {
    id: String(r.id),
    requesterAccountId: String(r.requester_account_id),
    requestKind: String(r.request_kind) as DeletionRequest['requestKind'],
    subjectNote: String(r.subject_note),
    status: String(r.status) as DeletionRequest['status'],
    createdAt: String(r.created_at),
    reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
  };
}

export async function createAccountDeletionRequest(
  client: PoolClient,
  accountId: string,
  input: { requestKind: string; subjectNote: string },
): Promise<DeletionRequest> {
  const kind = String(input.requestKind ?? '').trim();
  if (kind !== 'own_login' && kind !== 'linked_child' && kind !== 'staff_record') {
    throw new TenantAccessError('VALIDATION_ERROR', 'requestKind is not allowed');
  }
  if (kind === 'linked_child') {
    const parent = await accountHasRole(client, accountId, 'parent');
    if (!parent) {
      throw new TenantAccessError('ROLE_REQUIRED', 'Only a parent can request linked-child deletion review');
    }
  }
  const subjectNote = requireNote(input.subjectNote, 'subjectNote', 8);
  const id = newId();
  try {
    await client.query(
      `INSERT INTO account_deletion_requests (
         id, requester_account_id, request_kind, subject_note, status
       ) VALUES ($1,$2,$3,$4,'pending')`,
      [id, accountId, kind, subjectNote],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError(
        'DELETION_REQUEST_OPEN',
        'You already have an open request of this kind',
      );
    }
    throw err;
  }
  await audit(client, accountId, 'account.deletion.request', 'account_deletion_request', id, kind);
  const row = await client.query(`SELECT * FROM account_deletion_requests WHERE id = $1`, [id]);
  return mapDeletion(row.rows[0] as Record<string, unknown>);
}

export async function listOwnDeletionRequests(
  client: PoolClient,
  accountId: string,
): Promise<DeletionRequest[]> {
  const result = await client.query(
    `SELECT * FROM account_deletion_requests WHERE requester_account_id = $1 ORDER BY created_at DESC`,
    [accountId],
  );
  return result.rows.map((r) => mapDeletion(r as Record<string, unknown>));
}

export async function listSchoolDeletionRequests(
  client: PoolClient,
  accountId: string,
): Promise<DeletionRequest[]> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (!admin) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin is required to review deletion requests');
  }
  const result = await client.query(
    `SELECT * FROM account_deletion_requests ORDER BY created_at DESC`,
  );
  return result.rows.map((r) => mapDeletion(r as Record<string, unknown>));
}

export async function reviewAccountDeletionRequest(
  client: PoolClient,
  accountId: string,
  requestId: string,
  decision: 'recorded' | 'declined',
  note: string,
): Promise<DeletionRequest> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (!admin) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin is required to review deletion requests');
  }
  const id = requireUuid(requestId, 'requestId');
  const reviewNote = requireNote(note, 'reviewNote', 3);
  if (decision !== 'recorded' && decision !== 'declined') {
    throw new TenantAccessError('VALIDATION_ERROR', 'decision must be recorded or declined');
  }
  const existing = await client.query(`SELECT * FROM account_deletion_requests WHERE id = $1`, [id]);
  if (!existing.rows[0]) throw new TenantAccessError('DELETION_NOT_FOUND', 'Deletion request not found');
  if (String(existing.rows[0].status) !== 'pending') {
    throw new TenantAccessError('DELETION_STATUS', 'Only a pending request can be reviewed');
  }
  if (String(existing.rows[0].requester_account_id) === accountId) {
    throw new TenantAccessError('DELETION_SELF_REVIEW', 'Another administrator must review this request');
  }
  await client.query(
    `UPDATE account_deletion_requests
     SET status = $2, reviewer_account_id = $3, reviewed_at = now(), review_note = $4
     WHERE id = $1`,
    [id, decision, accountId, reviewNote],
  );
  await audit(
    client,
    accountId,
    'account.deletion.review',
    'account_deletion_request',
    id,
    `${decision} (no purge)`,
  );
  const row = await client.query(`SELECT * FROM account_deletion_requests WHERE id = $1`, [id]);
  return mapDeletion(row.rows[0] as Record<string, unknown>);
}
