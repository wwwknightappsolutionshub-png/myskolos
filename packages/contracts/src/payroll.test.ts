import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PayPeriodCreateSchema,
  PayrollDisputeCreateSchema,
  PayrollDisputeReplySchema,
  PayrollEntryCreateSchema,
  PayrollLinePatchSchema,
  PayrollRunCreateSchema,
  StaffPayItemsReplaceSchema,
} from './payroll.js';

const uuid = '11111111-1111-4111-8111-111111111111';

test('pay items require integer kobo and earning/deduction kinds', () => {
  const ok = StaffPayItemsReplaceSchema.parse({
    items: [
      { kind: 'earning', code: 'BASIC', description: 'Basic pay', amountKobo: 25000000 },
      { kind: 'deduction', code: 'RENT', description: 'Rent', amountKobo: 500000 },
    ],
  });
  assert.equal(ok.items[0]?.amountKobo, 25000000);
  assert.throws(() =>
    StaffPayItemsReplaceSchema.parse({
      items: [{ kind: 'tax', code: 'PAYE', description: 'PAYE', amountKobo: 1 }],
    }),
  );
  assert.throws(() =>
    StaffPayItemsReplaceSchema.parse({
      items: [{ kind: 'earning', code: 'BASIC', description: 'Basic', amountKobo: 1.5 }],
    }),
  );
});

test('payroll run create is period-scoped; line patch is allowlisted', () => {
  PayPeriodCreateSchema.parse({
    name: 'October 2026',
    startsOn: '2026-10-01',
    endsOn: '2026-10-31',
  });
  PayrollRunCreateSchema.parse({ payPeriodId: uuid });
  PayrollLinePatchSchema.parse({ amountKobo: 100 });
  assert.throws(() => PayrollLinePatchSchema.parse({ amountKobo: 100, status: 'paid' }));
  const entry = PayrollEntryCreateSchema.parse({
    periodMonth: '2026-11',
    staffId: uuid,
    grossKobo: 5000000,
  });
  assert.deepEqual(entry.deductions, []);
  PayrollEntryCreateSchema.parse({
    periodMonth: '2026-11',
    staffId: uuid,
    grossKobo: 5000000,
    deductions: [{ amountKobo: 100000, description: 'Staff loan repayment' }],
  });
  assert.throws(() =>
    PayrollEntryCreateSchema.parse({
      periodMonth: '2026-11',
      staffId: uuid,
      grossKobo: 1,
      deductions: [{ amountKobo: 100000, description: '' }],
    }),
  );
  assert.throws(() =>
    PayrollEntryCreateSchema.parse({
      periodMonth: '2026-13',
      staffId: uuid,
      grossKobo: 1,
    }),
  );
});

test('payslip deduction dispute requires a 10–800 character reason', () => {
  PayrollDisputeCreateSchema.parse({ reason: 'Union dues should not apply this month.' });
  assert.throws(() => PayrollDisputeCreateSchema.parse({ reason: 'too short' }));
});

test('payslip dispute reply is 2–800 characters', () => {
  PayrollDisputeReplySchema.parse({ body: 'We will review the union line.' });
  assert.throws(() => PayrollDisputeReplySchema.parse({ body: 'x' }));
});
