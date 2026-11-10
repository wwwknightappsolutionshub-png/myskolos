import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isWebsiteSlug, sanitizeWebsiteHtml } from '../website.js';

test('website slugs are the approved WEB-01 set and HTML is sanitised', () => {
  assert.equal(isWebsiteSlug('home'), true);
  assert.equal(isWebsiteSlug('about'), true);
  assert.equal(isWebsiteSlug('leadership'), true);
  assert.equal(isWebsiteSlug('admissions'), true);
  assert.equal(isWebsiteSlug('blog'), false);
  const cleaned = sanitizeWebsiteHtml('<p>Hello</p><script>alert(1)</script>');
  assert.equal(cleaned.includes('<script>'), false);
  assert.equal(cleaned.includes('<p>'), true);
});
