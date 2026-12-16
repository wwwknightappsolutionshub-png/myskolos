import assert from 'node:assert/strict';
import test from 'node:test';
import { attendanceTodayLabel } from '../home-kpi-metrics.js';

test('attendance today label uses line plus five for excellent', () => {
  assert.equal(attendanceTodayLabel(96, 90), 'Excellent');
  assert.equal(attendanceTodayLabel(90, 90), 'On Track');
  assert.equal(attendanceTodayLabel(70, 90), 'Needs attention');
  assert.equal(attendanceTodayLabel(null, 90), null);
});