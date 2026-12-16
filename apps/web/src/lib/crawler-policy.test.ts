import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import {
  isKnownCrawlerUserAgent,
  isPrivateHtmlRoute,
  PRIVATE_HTML_PREFIXES,
  shouldDenyAutomatedAuthPost,
} from './crawler-policy.js';

test('private HTML routes include school app, sign-in, and platform', () => {
  assert.ok(isPrivateHtmlRoute('/app'));
  assert.ok(isPrivateHtmlRoute('/app/students'));
  assert.ok(isPrivateHtmlRoute('/welcome'));
  assert.ok(isPrivateHtmlRoute('/welcome/reset'));
  assert.ok(isPrivateHtmlRoute('/engine/welcome'));
  assert.ok(isPrivateHtmlRoute('/api/v1/auth/csrf'));
  assert.equal(isPrivateHtmlRoute('/'), false);
  assert.equal(isPrivateHtmlRoute('/modules'), false);
  assert.ok(PRIVATE_HTML_PREFIXES.includes('/welcome'));
});

test('known crawler user agents are flagged', () => {
  assert.equal(isKnownCrawlerUserAgent(''), false);
  assert.equal(isKnownCrawlerUserAgent(null), false);
  assert.equal(isKnownCrawlerUserAgent('curl/8.0'), true);
  assert.equal(isKnownCrawlerUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)'), true);
  assert.equal(isKnownCrawlerUserAgent('SemrushBot/7'), true);
  assert.equal(
    isKnownCrawlerUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ),
    false,
  );
});

test('shouldDenyAutomatedAuthPost blocks curl on session POST only', () => {
  const curlSession = new NextRequest('http://localhost/api/v1/auth/session', {
    method: 'POST',
    headers: { 'user-agent': 'curl/8.0' },
  });
  assert.equal(shouldDenyAutomatedAuthPost(curlSession), true);

  const browserSession = new NextRequest('http://localhost/api/v1/auth/session', {
    method: 'POST',
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    },
  });
  assert.equal(shouldDenyAutomatedAuthPost(browserSession), false);

  const curlGet = new NextRequest('http://localhost/api/v1/auth/csrf', {
    method: 'GET',
    headers: { 'user-agent': 'curl/8.0' },
  });
  assert.equal(shouldDenyAutomatedAuthPost(curlGet), false);
});