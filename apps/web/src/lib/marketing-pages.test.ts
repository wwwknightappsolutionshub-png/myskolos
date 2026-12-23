import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKETING_PAGES, marketingPageByPath } from './marketing-pages';
import robots from '../app/robots';
import sitemap from '../app/sitemap';

test('MKT-01 inventory includes required public pages', () => {
  const paths = MARKETING_PAGES.map((p) => p.path).sort();
  assert.deepEqual(paths, [
    '/',
    '/about',
    '/contact',
    '/data-processing',
    '/modules',
    '/pricing',
    '/privacy',
    '/resources',
    '/security',
    '/terms',
  ]);
  for (const page of MARKETING_PAGES) {
    assert.ok(page.title.length > 0);
    assert.ok(page.description.length > 40);
  }
  const descriptions = new Set(MARKETING_PAGES.map((p) => p.description));
  assert.equal(descriptions.size, MARKETING_PAGES.length, 'page descriptions must be unique');
});

test('marketingPageByPath resolves home and modules', () => {
  assert.equal(marketingPageByPath('/')?.title, 'MySkolOS');
  assert.equal(marketingPageByPath('/modules')?.path, '/modules');
  assert.equal(marketingPageByPath('/nope'), undefined);
});

test('sitemap lists every sitemap-marked marketing page and no /app routes', () => {
  const entries = sitemap();
  const urls = entries.map((e) => e.url);
  assert.ok(urls.some((u) => u.endsWith('/')));
  assert.ok(urls.some((u) => u.includes('/modules')));
  assert.ok(urls.some((u) => u.includes('/privacy')));
  assert.ok(!urls.some((u) => u.includes('/app')));
  assert.ok(!urls.some((u) => u.includes('/welcome')));
  assert.equal(entries.length, MARKETING_PAGES.filter((p) => p.sitemap).length);
});

test('robots disallows private and auth surfaces', () => {
  const r = robots();
  const disallow = Array.isArray(r.rules) ? r.rules[0]?.disallow : r.rules.disallow;
  const list = Array.isArray(disallow) ? disallow : [disallow];
  assert.ok(list.includes('/app/'));
  assert.ok(list.includes('/welcome'));
  assert.ok(list.includes('/welcome/'));
  assert.ok(list.includes('/onboarding'));
  assert.ok(list.includes('/platform/'));
  assert.ok(list.includes('/api/'));
  assert.ok(typeof r.sitemap === 'string' && r.sitemap.includes('sitemap.xml'));
});
