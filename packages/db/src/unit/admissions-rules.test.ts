import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import { nextAdmissionStatus } from '../admissions.js';

test('admission decisions follow received → review → offer → accept', () => {
  assert.equal(nextAdmissionStatus('received', 'review'), 'under_review');
  assert.equal(nextAdmissionStatus('under_review', 'offer'), 'offered');
  assert.equal(nextAdmissionStatus('offered', 'accept'), 'accepted');
});

test('cannot enrol via decision; reject/withdraw allowed from open states', () => {
  assert.throws(
    () => nextAdmissionStatus('accepted', 'offer'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'DECISION_INVALID',
  );
  assert.equal(nextAdmissionStatus('accepted', 'reject'), 'rejected');
  assert.equal(nextAdmissionStatus('received', 'withdraw'), 'withdrawn');
  assert.equal(nextAdmissionStatus('under_review', 'waitlist'), 'waitlisted');
  assert.equal(nextAdmissionStatus('waitlisted', 'offer'), 'offered');
  assert.throws(
    () => nextAdmissionStatus('enrolled', 'accept'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'DECISION_INVALID',
  );
});
