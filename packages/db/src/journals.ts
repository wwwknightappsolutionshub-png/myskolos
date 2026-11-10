import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { assertChartCodesActiveForPost } from './chart-of-accounts.js';
import { assertOpenAccountingPeriod } from './accounting-close.js';

export const LEDGER_CURRENCY = 'NGN';
const MAX_KOBO = 100_000_000_000;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function requireJournalSourceId(value: string, field = 'sourceId'): string {
  const v = String(value ?? '').trim();
  if (!UUID_RE.test(v)) {
    throw new TenantAccessError('LEDGER_INVALID', `${field} is required`);
  }
  return v;
}

export function requireJournalOccurredOn(value: string): string {
  const v = String(value ?? '').trim();
  if (!ISO_DATE_RE.test(v)) {
    throw new TenantAccessError('LEDGER_INVALID', 'occurredOn must be YYYY-MM-DD');
  }
  return v;
}

export function asJournalKobo(value: unknown, field: string): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || !Number.isSafeInteger(n) || n < 0 || n > MAX_KOBO) {
    throw new TenantAccessError('MONEY_INVALID', `${field} must be an integer kobo amount`);
  }
  return n;
}

function sanitizeNarration(value: string): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 400);
  if (cleaned.length < 3) {
    throw new TenantAccessError('LEDGER_INVALID', 'narration must be 3–400 characters');
  }
  return cleaned;
}

export const GL_ACCOUNTS = {
  cash: { code: '1000', name: 'Staff-recorded cash' },
  feesReceivable: { code: '1100', name: 'Fees receivable' },
  payePayable: { code: '2200', name: 'PAYE / payroll deductions payable' },
  feeIncome: { code: '4100', name: 'Fee income' },
  feeDiscounts: { code: '4105', name: 'Fee discounts' },
  operatingExpense: { code: '5100', name: 'Operating expenses' },
  payrollExpense: { code: '5200', name: 'Payroll expense' },
} as const;

export type JournalSourceType =
  | 'invoice'
  | 'payment'
  | 'refund'
  | 'expense'
  | 'payroll'
  | 'invoice_void'
  | 'payment_reverse';

export type JournalLineInput = {
  account: { code: string; name: string };
  debitKobo?: number;
  creditKobo?: number;
};

export type PostedJournal = {
  id: string;
  journalNumber: string;
  occurredOn: string;
  sourceType: JournalSourceType;
  sourceId: string;
  narration: string;
  lines: Array<{
    seq: number;
    accountCode: string;
    accountName: string;
    debitKobo: number;
    creditKobo: number;
  }>;
};

export function assertBalancedJournalLines(lines: JournalLineInput[]): {
  debit: number;
  credit: number;
} {
  if (lines.length < 2) {
    throw new TenantAccessError('JOURNAL_UNBALANCED', 'a journal needs at least two lines');
  }
  let debit = 0;
  let credit = 0;
  for (const line of lines) {
    const d = Math.trunc(line.debitKobo ?? 0);
    const c = Math.trunc(line.creditKobo ?? 0);
    if (d < 0 || c < 0 || (d === 0) === (c === 0)) {
      throw new TenantAccessError('JOURNAL_LINE_INVALID', 'each line is debit or credit, not both');
    }
    debit += d;
    credit += c;
  }
  if (debit !== credit || debit <= 0) {
    throw new TenantAccessError('JOURNAL_UNBALANCED', 'debits must equal credits');
  }
  return { debit, credit };
}

async function allocateJournalNumber(client: PoolClient, occurredOn: string): Promise<string> {
  const yearKey = requireJournalOccurredOn(occurredOn).slice(0, 4);
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ('journal', $1, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences SET next_value = next_value + 1
     WHERE kind = 'journal' AND year_key = $1
     RETURNING next_value - 1 AS n`,
    [yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate journal number');
  return `JNL-${yearKey}-${String(n).padStart(4, '0')}`;
}

export async function postBalancedJournal(
  client: PoolClient,
  accountId: string,
  input: {
    occurredOn: string;
    sourceType: JournalSourceType;
    sourceId: string;
    narration: string;
    lines: JournalLineInput[];
  },
): Promise<PostedJournal> {
  assertBalancedJournalLines(input.lines);
  await assertChartCodesActiveForPost(client, input.lines);
  const sourceId = requireJournalSourceId(input.sourceId);
  const occurredOn = requireJournalOccurredOn(input.occurredOn);
  await assertOpenAccountingPeriod(client, occurredOn);
  const narration = sanitizeNarration(input.narration);
  const existing = await client.query(
    `SELECT id FROM ledger_journals WHERE source_type = $1 AND source_id = $2`,
    [input.sourceType, sourceId],
  );
  if (existing.rows[0]) {
    return getJournal(client, String(existing.rows[0].id));
  }
  const id = newId();
  const number = await allocateJournalNumber(client, occurredOn);
  try {
    await client.query(
      `INSERT INTO ledger_journals (
         id, journal_number, occurred_on, source_type, source_id, narration, currency, created_by
       ) VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8)`,
      [
        id,
        number,
        occurredOn,
        input.sourceType,
        sourceId,
        narration,
        LEDGER_CURRENCY,
        accountId,
      ],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      const raced = await client.query(
        `SELECT id FROM ledger_journals WHERE source_type = $1 AND source_id = $2`,
        [input.sourceType, sourceId],
      );
      if (raced.rows[0]) return getJournal(client, String(raced.rows[0].id));
    }
    throw err;
  }
  let seq = 0;
  for (const line of input.lines) {
    seq += 1;
    await client.query(
      `INSERT INTO ledger_journal_lines (
         id, journal_id, seq, account_code, account_name, debit_kobo, credit_kobo
       ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        newId(),
        id,
        seq,
        line.account.code,
        line.account.name,
        asJournalKobo(line.debitKobo ?? 0, 'debitKobo'),
        asJournalKobo(line.creditKobo ?? 0, 'creditKobo'),
      ],
    );
  }
  return getJournal(client, id);
}

async function getJournal(client: PoolClient, id: string): Promise<PostedJournal> {
  const head = await client.query(`SELECT * FROM ledger_journals WHERE id = $1`, [id]);
  if (!head.rows[0]) throw new TenantAccessError('JOURNAL_NOT_FOUND', 'journal not found');
  const lines = await client.query(
    `SELECT seq, account_code, account_name, debit_kobo, credit_kobo
     FROM ledger_journal_lines WHERE journal_id = $1 ORDER BY seq`,
    [id],
  );
  return {
    id,
    journalNumber: String(head.rows[0].journal_number),
    occurredOn: String(head.rows[0].occurred_on).slice(0, 10),
    sourceType: String(head.rows[0].source_type) as JournalSourceType,
    sourceId: String(head.rows[0].source_id),
    narration: String(head.rows[0].narration),
    lines: lines.rows.map((r) => ({
      seq: Number(r.seq),
      accountCode: String(r.account_code),
      accountName: String(r.account_name),
      debitKobo: Number(r.debit_kobo),
      creditKobo: Number(r.credit_kobo),
    })),
  };
}

export async function journalInvoiceIssue(
  client: PoolClient,
  accountId: string,
  input: {
    invoiceId: string;
    invoiceNumber: string;
    occurredOn: string;
    grossKobo: number;
    discountKobo: number;
    totalKobo: number;
  },
): Promise<void> {
  const grossKobo = asJournalKobo(input.grossKobo, 'grossKobo');
  const discountKobo = asJournalKobo(input.discountKobo, 'discountKobo');
  const totalKobo = asJournalKobo(input.totalKobo, 'totalKobo');
  if (grossKobo !== totalKobo + discountKobo) {
    throw new TenantAccessError('JOURNAL_AMOUNT_MISMATCH', 'invoice journal amounts do not freeze');
  }
  const lines: JournalLineInput[] = [];
  if (totalKobo > 0) {
    lines.push({ account: GL_ACCOUNTS.feesReceivable, debitKobo: totalKobo });
  }
  if (discountKobo > 0) {
    lines.push({ account: GL_ACCOUNTS.feeDiscounts, debitKobo: discountKobo });
  }
  if (grossKobo > 0) {
    lines.push({ account: GL_ACCOUNTS.feeIncome, creditKobo: grossKobo });
  }
  if (lines.length < 2) return;
  await postBalancedJournal(client, accountId, {
    occurredOn: input.occurredOn,
    sourceType: 'invoice',
    sourceId: requireJournalSourceId(input.invoiceId, 'invoiceId'),
    narration: `Issue ${String(input.invoiceNumber).slice(0, 80)}`,
    lines,
  });
}

export async function journalInvoiceVoid(
  client: PoolClient,
  accountId: string,
  input: {
    invoiceId: string;
    invoiceNumber: string;
    occurredOn: string;
    grossKobo: number;
    discountKobo: number;
    totalKobo: number;
  },
): Promise<void> {
  const grossKobo = asJournalKobo(input.grossKobo, 'grossKobo');
  const discountKobo = asJournalKobo(input.discountKobo, 'discountKobo');
  const totalKobo = asJournalKobo(input.totalKobo, 'totalKobo');
  if (grossKobo !== totalKobo + discountKobo) {
    throw new TenantAccessError('JOURNAL_AMOUNT_MISMATCH', 'void journal amounts do not freeze');
  }
  const lines: JournalLineInput[] = [];
  if (grossKobo > 0) {
    lines.push({ account: GL_ACCOUNTS.feeIncome, debitKobo: grossKobo });
  }
  if (discountKobo > 0) {
    lines.push({ account: GL_ACCOUNTS.feeDiscounts, creditKobo: discountKobo });
  }
  if (totalKobo > 0) {
    lines.push({ account: GL_ACCOUNTS.feesReceivable, creditKobo: totalKobo });
  }
  if (lines.length < 2) return;
  await postBalancedJournal(client, accountId, {
    occurredOn: input.occurredOn,
    sourceType: 'invoice_void',
    sourceId: requireJournalSourceId(input.invoiceId, 'invoiceId'),
    narration: `Void ${String(input.invoiceNumber).slice(0, 80)}`,
    lines,
  });
}

export async function journalPaymentReverse(
  client: PoolClient,
  accountId: string,
  input: { paymentId: string; paymentNumber: string; occurredOn: string; amountKobo: number },
): Promise<void> {
  const amountKobo = asJournalKobo(input.amountKobo, 'amountKobo');
  if (amountKobo <= 0) return;
  await postBalancedJournal(client, accountId, {
    occurredOn: input.occurredOn,
    sourceType: 'payment_reverse',
    sourceId: requireJournalSourceId(input.paymentId, 'paymentId'),
    narration: `Reverse ${String(input.paymentNumber).slice(0, 80)}`,
    lines: [
      { account: GL_ACCOUNTS.feesReceivable, debitKobo: amountKobo },
      { account: GL_ACCOUNTS.cash, creditKobo: amountKobo },
    ],
  });
}

export async function journalPaymentPost(
  client: PoolClient,
  accountId: string,
  input: { paymentId: string; paymentNumber: string; occurredOn: string; amountKobo: number },
): Promise<void> {
  const amountKobo = asJournalKobo(input.amountKobo, 'amountKobo');
  if (amountKobo <= 0) return;
  await postBalancedJournal(client, accountId, {
    occurredOn: input.occurredOn,
    sourceType: 'payment',
    sourceId: requireJournalSourceId(input.paymentId, 'paymentId'),
    narration: `Staff-recorded ${String(input.paymentNumber).slice(0, 80)}`,
    lines: [
      { account: GL_ACCOUNTS.cash, debitKobo: amountKobo },
      { account: GL_ACCOUNTS.feesReceivable, creditKobo: amountKobo },
    ],
  });
}

export async function journalRefund(
  client: PoolClient,
  accountId: string,
  input: { refundId: string; refundNumber: string; occurredOn: string; amountKobo: number },
): Promise<void> {
  const amountKobo = asJournalKobo(input.amountKobo, 'amountKobo');
  if (amountKobo <= 0) return;
  await postBalancedJournal(client, accountId, {
    occurredOn: input.occurredOn,
    sourceType: 'refund',
    sourceId: requireJournalSourceId(input.refundId, 'refundId'),
    narration: `Refund ${String(input.refundNumber).slice(0, 80)}`,
    lines: [
      { account: GL_ACCOUNTS.feesReceivable, debitKobo: amountKobo },
      { account: GL_ACCOUNTS.cash, creditKobo: amountKobo },
    ],
  });
}

export async function journalExpense(
  client: PoolClient,
  accountId: string,
  input: { expenseId: string; expenseNumber: string; occurredOn: string; amountKobo: number },
): Promise<void> {
  const amountKobo = asJournalKobo(input.amountKobo, 'amountKobo');
  if (amountKobo <= 0) return;
  await postBalancedJournal(client, accountId, {
    occurredOn: input.occurredOn,
    sourceType: 'expense',
    sourceId: requireJournalSourceId(input.expenseId, 'expenseId'),
    narration: `Expense ${String(input.expenseNumber).slice(0, 80)}`,
    lines: [
      { account: GL_ACCOUNTS.operatingExpense, debitKobo: amountKobo },
      { account: GL_ACCOUNTS.cash, creditKobo: amountKobo },
    ],
  });
}

export async function journalPayrollTransfer(
  client: PoolClient,
  accountId: string,
  input: {
    runId: string;
    runNumber: string;
    occurredOn: string;
    grossKobo: number;
    deductionKobo: number;
    netKobo: number;
  },
): Promise<void> {
  const grossKobo = asJournalKobo(input.grossKobo, 'grossKobo');
  const deductionKobo = asJournalKobo(input.deductionKobo, 'deductionKobo');
  const netKobo = asJournalKobo(input.netKobo, 'netKobo');
  if (grossKobo !== netKobo + deductionKobo) {
    throw new TenantAccessError('JOURNAL_AMOUNT_MISMATCH', 'payroll journal amounts do not freeze');
  }
  const lines: JournalLineInput[] = [];
  if (grossKobo > 0) {
    lines.push({ account: GL_ACCOUNTS.payrollExpense, debitKobo: grossKobo });
  }
  if (netKobo > 0) {
    lines.push({ account: GL_ACCOUNTS.cash, creditKobo: netKobo });
  }
  if (deductionKobo > 0) {
    lines.push({ account: GL_ACCOUNTS.payePayable, creditKobo: deductionKobo });
  }
  if (lines.length < 2) return;
  await postBalancedJournal(client, accountId, {
    occurredOn: input.occurredOn,
    sourceType: 'payroll',
    sourceId: requireJournalSourceId(input.runId, 'runId'),
    narration: `Payroll ${String(input.runNumber).slice(0, 80)} transferred (offline)`,
    lines,
  });
}

export async function listJournals(
  client: PoolClient,
  limit = 50,
): Promise<
  Array<{
    id: string;
    journalNumber: string;
    occurredOn: string;
    sourceType: string;
    narration: string;
    debitKobo: number;
    creditKobo: number;
  }>
> {
  const cap = Math.min(Math.max(1, limit), 200);
  const rows = await client.query(
    `SELECT j.id, j.journal_number, j.occurred_on, j.source_type, j.narration,
            COALESCE(SUM(l.debit_kobo),0)::bigint AS debit_kobo,
            COALESCE(SUM(l.credit_kobo),0)::bigint AS credit_kobo
     FROM ledger_journals j
     LEFT JOIN ledger_journal_lines l ON l.journal_id = j.id
     GROUP BY j.id
     ORDER BY j.occurred_on DESC, j.created_at DESC
     LIMIT $1`,
    [cap],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    journalNumber: String(r.journal_number),
    occurredOn: String(r.occurred_on).slice(0, 10),
    sourceType: String(r.source_type),
    narration: String(r.narration),
    debitKobo: Number(r.debit_kobo),
    creditKobo: Number(r.credit_kobo),
  }));
}

export async function getJournalDetail(client: PoolClient, journalId: string): Promise<PostedJournal> {
  return getJournal(client, requireJournalSourceId(journalId, 'journalId'));
}
