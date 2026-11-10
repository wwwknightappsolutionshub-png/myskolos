import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeMonthlyPayeKobo, computeAnnualPayeKobo } from '../paye.js';

test('PAYE: zero gross yields zero tax', () => {
  assert.equal(computeMonthlyPayeKobo(0), 0);
});

test('PAYE: ₦200,000 monthly basic produces positive statutory PAYE', () => {
  const monthly = computeMonthlyPayeKobo(20_000_000);
  assert.ok(monthly > 0);
  const annualGross = 20_000_000 * 12;
  const annualTax = computeAnnualPayeKobo(annualGross);
  assert.equal(monthly, Math.floor(annualTax / 12));
});

test('PAYE: CRA removes tax for very small gross', () => {
  assert.equal(computeAnnualPayeKobo(1_000_000), 0);
});
