import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  composeWeeklyParentNote,
  isMondayInLagos,
  previousCalendarWeek,
} from '../weekly-parent-updates.js';

describe('weekly parent notes', () => {
  it('skips a quiet week', () => {
    assert.equal(composeWeeklyParentNote({ absences: 0, lates: 0, newResults: 0 }), null);
  });

  it('writes facts only and never names a child', () => {
    const note = composeWeeklyParentNote({ absences: 1, lates: 2, newResults: 1 });
    assert.ok(note);
    assert.match(note, /1 absence/);
    assert.match(note, /2 late marks/);
    assert.match(note, /A new result was recorded/);
    assert.doesNotMatch(note, /Ada|Chinedu|student|child's name/i);
    assert.doesNotMatch(note, /pass|fail|lazy|brilliant/i);
  });

  it('uses the previous Mon–Sun in Lagos', () => {
    // Wednesday 29 Oct 2026 12:00 UTC is 13:00 Lagos; previous week is 19–25 Oct.
    const week = previousCalendarWeek(new Date('2026-10-29T12:00:00Z'));
    assert.deepEqual(week, { weekStart: '2026-10-19', weekEnd: '2026-10-25' });
    assert.equal(isMondayInLagos(new Date('2026-10-26T07:00:00Z')), true);
    assert.equal(isMondayInLagos(new Date('2026-10-27T07:00:00Z')), false);
  });
});
