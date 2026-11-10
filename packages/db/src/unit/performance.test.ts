import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  enumerateSchoolDays,
  missingSchoolDays,
  recordingTotalsAgree,
  weekCommencingMonday,
  RECORDING_COMPLETENESS_POLICY,
} from '../performance.js';

test('enumerateSchoolDays counts weekdays through min(endsOn, asOf)', () => {
  assert.deepEqual(enumerateSchoolDays('2026-09-01', '2026-09-07', '2026-09-07'), [
    '2026-09-01',
    '2026-09-02',
    '2026-09-03',
    '2026-09-04',
    '2026-09-07',
  ]);
  assert.deepEqual(enumerateSchoolDays('2026-09-01', '2026-12-15', '2026-08-31'), []);
  assert.equal(enumerateSchoolDays('2026-09-01', '2026-09-04', '2026-09-10').length, 4);
});

test('weekCommencingMonday maps Sunday back to the prior Monday', () => {
  assert.equal(weekCommencingMonday('2026-09-02'), '2026-08-31');
  assert.equal(weekCommencingMonday('2026-08-31'), '2026-08-31');
  assert.equal(weekCommencingMonday('2026-09-06'), '2026-08-31');
});

test('missingSchoolDays lists weekdays without a register and totals agree', () => {
  const days = enumerateSchoolDays('2026-09-01', '2026-09-07', '2026-09-07');
  assert.deepEqual(missingSchoolDays(days, ['2026-09-01', '2026-09-03']), [
    '2026-09-02',
    '2026-09-04',
    '2026-09-07',
  ]);
  assert.equal(RECORDING_COMPLETENESS_POLICY, 'myskolos.recording-completeness.v1');
  assert.equal(
    recordingTotalsAgree({
      registerExpected: 5,
      registersTaken: 2,
      missingRegisterDays: 3,
      scoresExpected: 10,
      scoresEntered: 7,
      scoresMissing: 3,
      cardsEnrolled: 4,
      cardsDraft: 1,
      cardsIssued: 2,
      cardsNone: 1,
    }),
    true,
  );
  assert.equal(
    recordingTotalsAgree({
      registerExpected: 5,
      registersTaken: 2,
      missingRegisterDays: 2,
      scoresExpected: 10,
      scoresEntered: 7,
      scoresMissing: 3,
      cardsEnrolled: 4,
      cardsDraft: 1,
      cardsIssued: 2,
      cardsNone: 1,
    }),
    false,
  );
});
