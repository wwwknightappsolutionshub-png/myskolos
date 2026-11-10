import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  substitutionWeekDates,
  substitutionWeekdayFromIsoDate,
} from '../timetable-substitutions.js';

test('ISO weekday matches timesheet Monday=1 … Sunday=7', () => {
  assert.equal(substitutionWeekdayFromIsoDate('2026-11-02'), 1);
  assert.equal(substitutionWeekdayFromIsoDate('2026-11-07'), 6);
  assert.equal(substitutionWeekdayFromIsoDate('2026-11-08'), 7);
});

test('week dates are Monday–Sunday of the civil date', () => {
  const week = substitutionWeekDates('2026-11-04');
  assert.equal(week.from, '2026-11-02');
  assert.equal(week.to, '2026-11-08');
});
