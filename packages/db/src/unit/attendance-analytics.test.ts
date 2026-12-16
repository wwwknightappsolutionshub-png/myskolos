import assert from 'node:assert/strict';
import test from 'node:test';
import { attendedShare } from '../school-dashboard.js';

test('attendance analytics share matches home board rules', () => {
  assert.equal(attendedShare({ present: 2, late: 1, absent: 1, excused: 0 }), 75);
  assert.equal(attendedShare({ present: 1, late: 0, absent: 0, excused: 1 }), 100);
  assert.equal(attendedShare({ present: 0, late: 0, absent: 0, excused: 0 }), null);
});