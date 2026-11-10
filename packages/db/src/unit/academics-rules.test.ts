import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dateInInclusiveRange,
  dateRangesOverlap,
  pickWindowContainingDate,
  rangeContained,
} from '../academics-rules.js';

test('term dates overlap when inclusive ranges share a day', () => {
  assert.equal(dateRangesOverlap('2026-09-01', '2026-12-15', '2026-12-15', '2027-03-31'), true);
  assert.equal(dateRangesOverlap('2026-09-01', '2026-12-14', '2026-12-15', '2027-03-31'), false);
});

test('term dates must sit inside the academic year', () => {
  assert.equal(rangeContained('2026-09-01', '2026-12-15', '2026-09-01', '2027-07-31'), true);
  assert.equal(rangeContained('2026-08-01', '2026-12-15', '2026-09-01', '2027-07-31'), false);
});

test('dateInInclusiveRange includes start and end days', () => {
  assert.equal(dateInInclusiveRange('2026-09-01', '2026-09-01', '2026-12-15'), true);
  assert.equal(dateInInclusiveRange('2026-12-15', '2026-09-01', '2026-12-15'), true);
  assert.equal(dateInInclusiveRange('2026-12-16', '2026-09-01', '2026-12-15'), false);
});

test('pickWindowContainingDate prefers latest startsOn when overlapping', () => {
  assert.equal(
    pickWindowContainingDate(
      [
        { id: 'a', startsOn: '2026-01-01', endsOn: '2026-12-31' },
        { id: 'b', startsOn: '2026-06-01', endsOn: '2026-12-31' },
      ],
      '2026-07-01',
    ),
    'b',
  );
  assert.equal(
    pickWindowContainingDate(
      [{ id: 'a', startsOn: '2025-01-01', endsOn: '2025-12-31' }],
      '2026-07-01',
    ),
    null,
  );
});

test('new-year-2027 window rejects 2026 term dates (UI default mismatch case)', () => {
  assert.equal(
    rangeContained('2026-09-01', '2026-12-15', '2027-01-01', '2027-04-20'),
    false,
  );
  assert.equal(
    rangeContained('2027-01-01', '2027-03-31', '2027-01-01', '2027-04-20'),
    true,
  );
});
