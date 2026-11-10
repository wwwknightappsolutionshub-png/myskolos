import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PAYROLL_CURRENCY,
  PAYROLL_ENTRY_STATUSES,
  PAYROLL_POLICY_APPROVAL,
  PAYROLL_RUN_STATUSES,
  PAY_ITEM_KINDS,
  isStaffPayrollEligible,
  monthPeriodBounds,
  payrollPayslipPdfBytes,
  reconcilePayrollTotals,
} from '../payroll.js';
import { computeMonthlyPayeKobo } from '../paye.js';

test('payroll uses configured kobo items; NGN is a launch default, not a legal rule', () => {
  assert.equal(PAYROLL_CURRENCY, 'NGN');
  assert.equal(PAYROLL_POLICY_APPROVAL, 'owner_approved');
  assert.deepEqual([...PAY_ITEM_KINDS], ['earning', 'deduction']);
  assert.deepEqual([...PAYROLL_RUN_STATUSES], [
    'draft',
    'pending_approval',
    'approved',
    'transferred',
  ]);
});

test('draft net pay is earnings minus deductions using integer kobo', () => {
  const totals = reconcilePayrollTotals([
    { kind: 'earning', amountKobo: 250_000_00 },
    { kind: 'earning', amountKobo: 20_000_00 },
    { kind: 'deduction', amountKobo: 5_000_00 },
  ]);
  assert.equal(totals.grossKobo, 270_000_00);
  assert.equal(totals.deductionKobo, 5_000_00);
  assert.equal(totals.netKobo, 265_000_00);
});

test('inactive and suspended staff are not payroll-eligible', () => {
  const period = { periodStartsOn: '2026-10-01', periodEndsOn: '2026-10-31' };
  assert.equal(
    isStaffPayrollEligible({
      employmentStatus: 'active',
      startedOn: '2026-01-01',
      endedOn: null,
      ...period,
    }),
    true,
  );
  assert.equal(
    isStaffPayrollEligible({
      employmentStatus: 'suspended',
      startedOn: null,
      endedOn: null,
      ...period,
    }),
    false,
  );
  assert.equal(
    isStaffPayrollEligible({
      employmentStatus: 'inactive',
      startedOn: null,
      endedOn: '2026-09-30',
      ...period,
    }),
    false,
  );
});

test('statutory PAYE is a positive monthly deduction on typical basic pay', () => {
  assert.ok(computeMonthlyPayeKobo(20_000_000) > 0);
});

test('staff payslip PDF is a real PDF document, not an HTML stub', () => {
  const bytes = payrollPayslipPdfBytes({
    title: 'Payslip PR-1',
    schoolName: 'Acceptance College A',
    staffName: 'Local Teacher',
    staffNumber: 'STA-2026-0005',
    periodName: 'October 2026',
    items: [
      { label: 'Gross salary (earning)', amount: 'NGN 250,000.00' },
      { label: 'Net pay', amount: 'NGN 215,833.34', emphasis: true },
    ],
    platformName: 'MySkolOS',
    platformSite: 'https://myskolos.com',
  });
  const text = bytes.toString('latin1');
  assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
  assert.match(text, /Payslip PR-1/);
  assert.match(text, /Acceptance College A/);
  assert.match(text, /Powered by: MySkolOS/);
  assert.match(text, /myskolos\.com/);
  assert.match(text, /Helvetica-Bold/);
  assert.match(text, /1 0 0 1 48 651 Tm \(ITEM\)/);
  assert.match(text, /1 0 0 1 420 651 Tm \(AMOUNT\)/);
  assert.match(text, /1 0 0 1 48 622 Tm \(Gross salary \\\(earning\\\)\)/);
  assert.match(text, /1 0 0 1 420 622 Tm \(NGN 250,000.00\)/);
});

test('month period uses calendar month bounds', () => {
  assert.deepEqual(monthPeriodBounds('2026-11'), {
    name: 'November 2026',
    startsOn: '2026-11-01',
    endsOn: '2026-11-30',
  });
  assert.deepEqual(monthPeriodBounds('2026-02'), {
    name: 'February 2026',
    startsOn: '2026-02-01',
    endsOn: '2026-02-28',
  });
  assert.deepEqual([...PAYROLL_ENTRY_STATUSES], ['pending_approval', 'approved', 'declined']);
});
