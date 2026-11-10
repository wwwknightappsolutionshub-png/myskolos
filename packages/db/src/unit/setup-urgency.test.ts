import assert from 'node:assert/strict';
import test from 'node:test';
import { computeSetupUrgency } from '../school-setup.js';

test('complete stages stay green', () => {
  const result = computeSetupUrgency({
    status: 'complete',
    requiredForPilot: true,
    daysOpen: 30,
    deferredUntil: null,
  });
  assert.equal(result.urgency, 'green');
});

test('required incomplete bands: green / orange / red by days open', () => {
  assert.equal(
    computeSetupUrgency({
      status: 'incomplete',
      requiredForPilot: true,
      daysOpen: 1,
      deferredUntil: null,
    }).urgency,
    'green',
  );
  assert.equal(
    computeSetupUrgency({
      status: 'incomplete',
      requiredForPilot: true,
      daysOpen: 4,
      deferredUntil: null,
    }).urgency,
    'orange',
  );
  assert.equal(
    computeSetupUrgency({
      status: 'incomplete',
      requiredForPilot: true,
      daysOpen: 7,
      deferredUntil: null,
    }).urgency,
    'red',
  );
});

test('optional incomplete never goes red', () => {
  assert.equal(
    computeSetupUrgency({
      status: 'incomplete',
      requiredForPilot: false,
      daysOpen: 20,
      deferredUntil: null,
    }).urgency,
    'orange',
  );
});

test('deferred future is orange; expired deferral is red', () => {
  const now = new Date('2026-10-30T12:00:00.000Z');
  assert.equal(
    computeSetupUrgency({
      status: 'deferred',
      requiredForPilot: true,
      daysOpen: 5,
      deferredUntil: new Date('2026-11-05T12:00:00.000Z'),
      now,
    }).urgency,
    'orange',
  );
  assert.equal(
    computeSetupUrgency({
      status: 'deferred',
      requiredForPilot: true,
      daysOpen: 10,
      deferredUntil: new Date('2026-10-20T12:00:00.000Z'),
      now,
    }).urgency,
    'red',
  );
});
