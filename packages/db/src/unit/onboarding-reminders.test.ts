import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dueOnboardingMilestones,
  onboardingReminderCopy,
} from '../onboarding-reminders.js';
import { isSetupComplete, type SetupChecklistItem } from '../school-setup.js';

function item(
  partial: Partial<SetupChecklistItem> & Pick<SetupChecklistItem, 'code' | 'requiredForPilot' | 'status'>,
): SetupChecklistItem {
  return {
    title: partial.code,
    detail: '',
    urgency: 'green',
    urgencyLabel: 'ok',
    daysOpen: 0,
    ...partial,
  };
}

test('dueOnboardingMilestones: none before day 3', () => {
  const start = new Date('2026-10-01T00:00:00.000Z');
  assert.deepEqual(dueOnboardingMilestones(start, new Date('2026-10-03T23:59:00.000Z')), []);
});

test('dueOnboardingMilestones: day3 at 3 days, both at 7+', () => {
  const start = new Date('2026-10-01T00:00:00.000Z');
  assert.deepEqual(dueOnboardingMilestones(start, new Date('2026-10-04T00:00:00.000Z')), [
    'day3',
  ]);
  assert.deepEqual(dueOnboardingMilestones(start, new Date('2026-10-08T00:00:00.000Z')), [
    'day3',
    'day7',
  ]);
});

test('isSetupComplete ignores optional staff', () => {
  assert.equal(
    isSetupComplete([
      item({ code: 'school_profile', requiredForPilot: true, status: 'complete' }),
      item({ code: 'campus', requiredForPilot: true, status: 'complete' }),
      item({ code: 'academic_year', requiredForPilot: true, status: 'complete' }),
      item({ code: 'staff_directory', requiredForPilot: false, status: 'incomplete' }),
    ]),
    true,
  );
  assert.equal(
    isSetupComplete([
      item({ code: 'school_profile', requiredForPilot: true, status: 'complete' }),
      item({ code: 'campus', requiredForPilot: true, status: 'incomplete' }),
      item({ code: 'academic_year', requiredForPilot: true, status: 'complete' }),
      item({ code: 'staff_directory', requiredForPilot: false, status: 'complete' }),
    ]),
    false,
  );
});

test('onboardingReminderCopy mentions incomplete stages', () => {
  const copy = onboardingReminderCopy('day3', ['School profile', 'Academic year']);
  assert.match(copy.body, /School profile/);
  assert.match(copy.emailSubject, /day 3/i);
});
