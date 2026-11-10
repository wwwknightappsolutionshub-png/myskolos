import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASSIGNMENT_STATUSES } from '../assignments.js';
import { STAFF_EMPLOYMENT_STATUSES } from '../staff.js';

test('assignment statuses and staff employment values are the documented engineering defaults', () => {
  assert.deepEqual([...ASSIGNMENT_STATUSES], ['active', 'ended']);
  assert.deepEqual([...STAFF_EMPLOYMENT_STATUSES], ['active', 'inactive', 'suspended']);
});
