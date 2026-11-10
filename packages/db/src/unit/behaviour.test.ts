import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffMayViewStudentBehaviour } from '../behaviour.js';

test('parents and students are not staff viewers of behaviour records', () => {
  assert.equal(staffMayViewStudentBehaviour(['school_admin']), true);
  assert.equal(staffMayViewStudentBehaviour(['teacher']), true);
  assert.equal(staffMayViewStudentBehaviour(['health_officer']), true);
  assert.equal(staffMayViewStudentBehaviour(['parent']), false);
  assert.equal(staffMayViewStudentBehaviour(['student']), false);
  assert.equal(staffMayViewStudentBehaviour(['bursar']), false);
});
