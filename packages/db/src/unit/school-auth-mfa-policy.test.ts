import assert from 'node:assert/strict';
import { test } from 'node:test';
import { schoolAccountRolesRequireMandatoryMfa } from '../school-auth.js';

test('schoolAccountRolesRequireMandatoryMfa: student-only skips mandatory MFA', () => {
  assert.equal(schoolAccountRolesRequireMandatoryMfa(['student']), false);
});

test('schoolAccountRolesRequireMandatoryMfa: staff and parent roles still require MFA', () => {
  assert.equal(schoolAccountRolesRequireMandatoryMfa(['teacher']), true);
  assert.equal(schoolAccountRolesRequireMandatoryMfa(['parent']), true);
  assert.equal(schoolAccountRolesRequireMandatoryMfa(['school_admin']), true);
  assert.equal(schoolAccountRolesRequireMandatoryMfa(['student', 'teacher']), true);
  assert.equal(schoolAccountRolesRequireMandatoryMfa([]), true);
});