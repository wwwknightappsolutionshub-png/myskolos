import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assetAllocateAction } from '../fixed-assets.js';

test('first staff assignment is allocate; later change is reassign', () => {
  assert.equal(assetAllocateAction('none', '', '', 'staff', 'abc', ''), 'allocate');
  assert.equal(assetAllocateAction('staff', 'abc', '', 'staff', 'def', ''), 'reassign');
  assert.equal(assetAllocateAction('staff', 'abc', '', 'department', '', 'ICT'), 'reassign');
});
