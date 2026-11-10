import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASSESSMENT_STATUSES, ASSESSMENT_TYPES } from '../assessments.js';

test('assessment types and lifecycle are the documented engineering defaults', () => {
  assert.deepEqual([...ASSESSMENT_TYPES], ['classwork', 'test', 'exam', 'other']);
  assert.deepEqual([...ASSESSMENT_STATUSES], ['draft', 'open', 'closed']);
});
