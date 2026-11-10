import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import { billingWindow, catalogMatches, requireLedgerUuid } from '../ledger.js';

test('requireLedgerUuid rejects non-UUID query values fail-closed', () => {
  assert.throws(
    () => requireLedgerUuid("1; SELECT 1", 'academicTermId'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'LEDGER_INVALID',
  );
  assert.throws(
    () => requireLedgerUuid('', 'academicYearId'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'LEDGER_INVALID',
  );
  const id = '11111111-1111-4111-8111-111111111111';
  assert.equal(requireLedgerUuid(id, 'id'), id);
});

test('billing window is 16 weeks and lands on week 9 for a Sep–Dec term', () => {
  const win = billingWindow('2026-09-01', '2026-12-21', '2026-11-01');
  assert.equal(win.weekCount, 16);
  assert.equal(win.currentWeek, 9);
  assert.equal(win.weekEnds.length, 16);
  assert.equal(win.weekEnds[15], '2026-12-21');
});

test('catalogMatches applies only scoped catalog rows', () => {
  const ctx = {
    gradeLevelId: 'g1',
    classArmId: 'a1',
    academicYearId: 'y1',
    academicTermId: 't1',
  };
  assert.equal(
    catalogMatches(
      {
        grade_level_id: null,
        class_arm_id: null,
        academic_year_id: null,
        academic_term_id: null,
        active: true,
      },
      ctx,
    ),
    true,
  );
  assert.equal(
    catalogMatches(
      {
        grade_level_id: 'g2',
        class_arm_id: null,
        academic_year_id: null,
        academic_term_id: null,
        active: true,
      },
      ctx,
    ),
    false,
  );
  assert.equal(
    catalogMatches(
      {
        grade_level_id: null,
        class_arm_id: null,
        academic_year_id: 'y1',
        academic_term_id: 't2',
        active: true,
      },
      ctx,
    ),
    false,
  );
  assert.equal(
    catalogMatches(
      {
        grade_level_id: 'g1',
        class_arm_id: null,
        academic_year_id: null,
        academic_term_id: null,
        active: false,
      },
      ctx,
    ),
    false,
  );
});
