import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isInQuietHours,
  lagosDateTime,
  minutesOfDayInZone,
  quietHoursResumeAt,
} from '../quiet-hours.js';

test('quiet hours overnight, same-day, and Lagos resume', () => {
  const overnightStart = '21:00';
  const overnightEnd = '06:00';
  const at2100 = new Date('2026-01-15T20:00:00.000Z'); // 21:00 Africa/Lagos
  const at2059 = new Date('2026-01-15T19:59:00.000Z');
  const at0559 = new Date('2026-01-16T04:59:00.000Z');
  const at0600 = new Date('2026-01-16T05:00:00.000Z');
  const at2200 = new Date('2026-01-15T21:00:00.000Z');

  assert.equal(isInQuietHours(at2100, overnightStart, overnightEnd), true);
  assert.equal(isInQuietHours(at2059, overnightStart, overnightEnd), false);
  assert.equal(isInQuietHours(at0559, overnightStart, overnightEnd), true);
  assert.equal(isInQuietHours(at0600, overnightStart, overnightEnd), false);
  assert.equal(isInQuietHours(at2200, '12:00', '13:00'), false);
  assert.equal(isInQuietHours(new Date('2026-01-15T11:30:00.000Z'), '12:00', '13:00'), true);
  assert.equal(isInQuietHours(at2100, '21:00', '21:00'), false);

  const resume = quietHoursResumeAt(at2200, overnightStart, overnightEnd);
  assert.equal(resume.toISOString(), lagosDateTime('2026-01-16', '06:00').toISOString());
  assert.equal(quietHoursResumeAt(at0600, overnightStart, overnightEnd).toISOString(), at0600.toISOString());
});

test('Africa/Lagos has no daylight-saving shift', () => {
  const jan = new Date('2026-01-15T20:00:00.000Z');
  const jul = new Date('2026-07-15T20:00:00.000Z');
  assert.equal(minutesOfDayInZone(jan), 21 * 60);
  assert.equal(minutesOfDayInZone(jul), 21 * 60);
});
