import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import {
  GL_ACCOUNTS,
  assertBalancedJournalLines,
  asJournalKobo,
  requireJournalOccurredOn,
  requireJournalSourceId,
} from '../journals.js';
import { escapeCsvCell } from '../file-validation.js';
import { buildExpenseCsv } from '../ledger.js';

test('journal lines must balance in integer kobo', () => {
  const { debit, credit } = assertBalancedJournalLines([
    { account: GL_ACCOUNTS.feesReceivable, debitKobo: 80_000 },
    { account: GL_ACCOUNTS.feeDiscounts, debitKobo: 20_000 },
    { account: GL_ACCOUNTS.feeIncome, creditKobo: 100_000 },
  ]);
  assert.equal(debit, 100_000);
  assert.equal(credit, 100_000);
});

test('unbalanced or empty journals fail closed', () => {
  assert.throws(
    () =>
      assertBalancedJournalLines([
        { account: GL_ACCOUNTS.cash, debitKobo: 1 },
        { account: GL_ACCOUNTS.feesReceivable, creditKobo: 2 },
      ]),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'JOURNAL_UNBALANCED',
  );
});

test('journal source and date fail closed', () => {
  assert.throws(
    () => requireJournalSourceId('not-a-uuid'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'LEDGER_INVALID',
  );
  assert.throws(
    () => requireJournalOccurredOn('2026/11/01'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'LEDGER_INVALID',
  );
  assert.equal(requireJournalOccurredOn('2026-11-01'), '2026-11-01');
  assert.throws(
    () => asJournalKobo(1.5, 'kobo'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'MONEY_INVALID',
  );
  assert.throws(
    () => asJournalKobo(-1, 'kobo'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'MONEY_INVALID',
  );
});

test('invoice journal amounts must freeze gross = total + discount', async () => {
  const { journalInvoiceIssue } = await import('../journals.js');
  await assert.rejects(
    () =>
      journalInvoiceIssue({} as never, 'acct', {
        invoiceId: '11111111-1111-4111-8111-111111111111',
        invoiceNumber: 'INV-1',
        occurredOn: '2026-11-01',
        grossKobo: 100,
        discountKobo: 10,
        totalKobo: 80,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'JOURNAL_AMOUNT_MISMATCH',
  );
});

test('void journal amounts must freeze gross = total + discount', async () => {
  const { journalInvoiceVoid } = await import('../journals.js');
  await assert.rejects(
    () =>
      journalInvoiceVoid({} as never, 'acct', {
        invoiceId: '11111111-1111-4111-8111-111111111111',
        invoiceNumber: 'INV-1',
        occurredOn: '2026-11-01',
        grossKobo: 100,
        discountKobo: 10,
        totalKobo: 80,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'JOURNAL_AMOUNT_MISMATCH',
  );
});

test('expense CSV neutralizes formula cells', () => {
  const csv = buildExpenseCsv([
    {
      expenseNumber: 'EXP-2026-0001',
      categoryName: '=CMD',
      amountKobo: 150000,
      incurredOn: '2026-11-01',
      description: '+danger',
    },
  ]);
  assert.match(csv, /expense_number,category/);
  assert.equal(escapeCsvCell('=CMD'), `'=CMD`);
  assert.match(csv, /'=CMD/);
});
