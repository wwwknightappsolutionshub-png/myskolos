import assert from 'node:assert/strict';
import test from 'node:test';
import { attendedShare } from '../school-dashboard.js';

test('attended share counts present, late and excused, and ignores absent', () => {
  assert.equal(attendedShare({ present: 0, late: 0, absent: 0, excused: 0 }), null);
  assert.equal(attendedShare({ present: 1, late: 1, absent: 1, excused: 1 }), 75);
  assert.equal(attendedShare({ present: 0, late: 0, absent: 2, excused: 0 }), 0);
  assert.equal(attendedShare({ present: 0, late: 0, absent: 0, excused: 4 }), 100);
});
