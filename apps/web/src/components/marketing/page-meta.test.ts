import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marketingMetadata, marketingSiteMetadata } from './page-meta';

const loopbackEnv = { APP_PUBLIC_URL: 'http://127.0.0.1:3000' };
const prodEnv = { APP_PUBLIC_URL: 'https://www.myskolos.com' };

test('marketingMetadata noindexes on loopback origin', () => {
  const meta = marketingMetadata('/', undefined, loopbackEnv);
  assert.equal(meta.robots && 'index' in meta.robots && meta.robots.index, false);
});

test('marketingMetadata indexes when APP_PUBLIC_URL is public https', () => {
  const meta = marketingMetadata('/modules', undefined, prodEnv);
  assert.equal(meta.robots && 'index' in meta.robots && meta.robots.index, true);
  assert.ok(meta.openGraph?.images);
  assert.ok(meta.alternates?.canonical?.includes('myskolos.com'));
});

test('marketingSiteMetadata exposes keywords and metadataBase', () => {
  const site = marketingSiteMetadata(prodEnv);
  assert.ok(site.metadataBase);
  assert.ok(site.keywords && site.keywords.length > 5);
});