import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLegacyAuthPath } from './legacy-auth-paths.js';

test('legacy auth paths are retired but welcome and engine welcome stay live', () => {
  assert.equal(isLegacyAuthPath('/login'), true);
  assert.equal(isLegacyAuthPath('/sign-in'), true);
  assert.equal(isLegacyAuthPath('/sign-in/reset'), true);
  assert.equal(isLegacyAuthPath('/platform/sign-in'), true);
  assert.equal(isLegacyAuthPath('/welcome'), false);
  assert.equal(isLegacyAuthPath('/welcome/reset'), false);
  assert.equal(isLegacyAuthPath('/engine/welcome'), false);
});