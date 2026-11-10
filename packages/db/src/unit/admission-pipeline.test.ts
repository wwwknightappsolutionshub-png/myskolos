import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADMISSION_STATUSES } from '../admissions.js';

test('admission statuses cover waitlist plus the seven workspace stages', () => {
  assert.deepEqual([...ADMISSION_STATUSES], [
    'received',
    'under_review',
    'waitlisted',
    'offered',
    'accepted',
    'enrolled',
    'rejected',
    'withdrawn',
  ]);
});
