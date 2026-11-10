import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WebsitePagePatchSchema, WebsiteSeoPatchSchema } from './website.js';

test('website page and SEO payloads are strict', () => {
  WebsitePagePatchSchema.parse({ title: 'About our school', body: '<p>Welcome</p>' });
  assert.throws(() => WebsitePagePatchSchema.parse({ title: 'About our school', body: '<p>x</p>', extra: true }));
  WebsiteSeoPatchSchema.parse({ siteTitle: 'Greenfield', siteDescription: 'A school site', robotsIndex: false });
  assert.throws(() => WebsiteSeoPatchSchema.parse({ siteTitle: 'x', robotsIndex: true }));
});
