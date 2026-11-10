import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ATTENDANCE_STATUSES, attendanceDayWindow } from '../attendance.js';

test('attendance statuses are the documented engineering default set', () => {
  assert.deepEqual([...ATTENDANCE_STATUSES], ['present', 'absent', 'late', 'excused']);
});

test('class teachers may mark today only; future is locked and past is comment-only', () => {
  assert.equal(attendanceDayWindow('2026-11-05', '2026-11-04'), 'future');
  assert.equal(attendanceDayWindow('2026-11-04', '2026-11-04'), 'today');
  assert.equal(attendanceDayWindow('2026-11-03', '2026-11-04'), 'past');
});
