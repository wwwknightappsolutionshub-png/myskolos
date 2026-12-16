import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isKnownAutomatedUserAgent } from './automated-client.js';

test('automated user agents are denied on credential POSTs', () => {
  assert.equal(isKnownAutomatedUserAgent(''), true);
  assert.equal(isKnownAutomatedUserAgent('curl/8.4.0'), true);
  assert.equal(isKnownAutomatedUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)'), true);
  assert.equal(
    isKnownAutomatedUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ),
    false,
  );
});