import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { enrolmentCapacityPercent } from '../admissions.js';

describe('enrolment capacity', () => {
  it('returns null when no seats are set', () => {
    assert.equal(enrolmentCapacityPercent(4, 0), null);
  });

  it('rounds filled seats to one decimal', () => {
    assert.equal(enrolmentCapacityPercent(1, 3), 33.3);
    assert.equal(enrolmentCapacityPercent(3, 3), 100);
  });
});
