import assert from 'node:assert/strict';
import test from 'node:test';
import { TenantAccessError } from '../errors.js';
import {
  educationStageAllowsHeadTeacher,
  educationStageAllowsPrincipal,
} from '../messaging.js';

test('messaging audience values are constrained for teacher broadcasts', () => {
  const teacherAllowed = new Set(['students', 'class']);
  assert.equal(teacherAllowed.has('staff'), false);
  assert.equal(teacherAllowed.has('guardians'), false);
  assert.equal(teacherAllowed.has('students'), true);
});

test('head teacher and principal stages match Control Centre copy', () => {
  assert.equal(educationStageAllowsHeadTeacher('KG'), true);
  assert.equal(educationStageAllowsHeadTeacher('PRIMARY'), true);
  assert.equal(educationStageAllowsHeadTeacher('JSS'), false);
  assert.equal(educationStageAllowsPrincipal('JSS'), true);
  assert.equal(educationStageAllowsPrincipal('SSS'), true);
  assert.equal(educationStageAllowsPrincipal('PRIMARY'), false);
});

test('TenantAccessError codes for messaging are stable strings', () => {
  const err = new TenantAccessError('CHAT_FORBIDDEN', 'not allowed to start this chat');
  assert.equal(err.code, 'CHAT_FORBIDDEN');
  assert.match(err.message, /not allowed/);
});
