import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isSelfRetrospectiveReview,
  retrospectiveSubmitErrorMessage,
  validateRetrospectiveNotes,
} from './break-glass-retrospective.js';

test('validateRetrospectiveNotes rejects short and long notes', () => {
  assert.equal(validateRetrospectiveNotes('ab').ok, false);
  assert.equal(validateRetrospectiveNotes('   ').ok, false);
  assert.equal(validateRetrospectiveNotes('ok.').ok, true);
  assert.equal(validateRetrospectiveNotes('x'.repeat(2001)).ok, false);
  assert.equal(validateRetrospectiveNotes('x'.repeat(2000)).ok, true);
});

test('isSelfRetrospectiveReview matches requester only', () => {
  assert.equal(isSelfRetrospectiveReview('a1', 'a1'), true);
  assert.equal(isSelfRetrospectiveReview('a1', 'a2'), false);
  assert.equal(isSelfRetrospectiveReview('', 'a1'), false);
});

test('retrospectiveSubmitErrorMessage maps known API codes', () => {
  assert.match(
    retrospectiveSubmitErrorMessage(403, { code: 'GRANT_SELF_REVIEW' }),
    /Independent review/,
  );
  assert.match(
    retrospectiveSubmitErrorMessage(403, { code: 'GRANT_ALREADY_REVIEWED' }),
    /already has/,
  );
  assert.match(retrospectiveSubmitErrorMessage(400, { code: 'GRANT_INVALID' }), /invalid/i);
  assert.match(retrospectiveSubmitErrorMessage(401, { code: 'PLATFORM_AUTH_REQUIRED' }), /welcome/i);
  assert.match(retrospectiveSubmitErrorMessage(500, null), /Could not record/);
});
