import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeInternalRedirect } from './safe-redirect.js';

test('safeInternalRedirect allows /app paths only', () => {
  assert.equal(safeInternalRedirect('/app/setup'), '/app/setup');
  assert.equal(safeInternalRedirect('/welcome'), '/welcome');
  assert.equal(safeInternalRedirect('https://evil.example/phish'), '/app');
  assert.equal(safeInternalRedirect('//evil.example'), '/app');
  assert.equal(safeInternalRedirect('/elsewhere'), '/app');
});
