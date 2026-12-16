import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ATTENDANCE_STATUSES, attendanceDayWindow, normalizeAbsenceMark } from '../attendance.js';

test('attendance statuses are the documented engineering default set', () => {
  assert.deepEqual([...ATTENDANCE_STATUSES], ['present', 'absent', 'late', 'excused']);
});

test('absence reasons stay on absent or excused marks and excused is authorised', () => {
  assert.deepEqual(normalizeAbsenceMark({ status: 'present' }), {
    absenceReason: null,
    absenceAuthorised: null,
  });
  assert.deepEqual(
    normalizeAbsenceMark({ status: 'absent', absenceReason: 'illness', absenceAuthorised: false }),
    { absenceReason: 'illness', absenceAuthorised: false },
  );
  assert.deepEqual(normalizeAbsenceMark({ status: 'excused', absenceReason: 'transport' }), {
    absenceReason: 'transport',
    absenceAuthorised: true,
  });
  assert.throws(
    () => normalizeAbsenceMark({ status: 'present', absenceReason: 'illness' }),
    (err: unknown) => err instanceof Error && err.message.includes('reason applies only'),
  );
  assert.throws(
    () => normalizeAbsenceMark({ status: 'absent', absenceReason: 'holiday' }),
    (err: unknown) => err instanceof Error && err.message.includes('invalid absence reason'),
  );
});

test('class teachers may mark today only; future is locked and past is comment-only', () => {
  assert.equal(attendanceDayWindow('2026-11-05', '2026-11-04'), 'future');
  assert.equal(attendanceDayWindow('2026-11-04', '2026-11-04'), 'today');
  assert.equal(attendanceDayWindow('2026-11-03', '2026-11-04'), 'past');
});
