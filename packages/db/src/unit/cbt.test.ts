import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cbtRemainingSeconds } from '../cbt.js';

test('remaining seconds are server-clock and never negative', () => {
  const now = new Date('2026-11-07T12:00:00.000Z');
  assert.equal(cbtRemainingSeconds(now, new Date('2026-11-07T12:01:00.000Z')), 60);
  assert.equal(cbtRemainingSeconds(now, new Date('2026-11-07T11:59:00.000Z')), 0);
});
