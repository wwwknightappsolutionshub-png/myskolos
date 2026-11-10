import assert from 'node:assert/strict';
import { test } from 'node:test';
import { absoluteMarketingUrl, resolveMarketingOrigin } from './site-origin';

test('resolveMarketingOrigin falls back locally when APP_PUBLIC_URL missing', () => {
  const r = resolveMarketingOrigin({});
  assert.equal(r.origin, 'http://localhost:3000');
  assert.equal(r.productionConfigured, false);
  assert.equal(r.source, 'local_fallback');
});

test('resolveMarketingOrigin rejects non-http protocols', () => {
  const r = resolveMarketingOrigin({ APP_PUBLIC_URL: 'ftp://example.com' });
  assert.equal(r.origin, 'http://localhost:3000');
  assert.equal(r.productionConfigured, false);
});

test('resolveMarketingOrigin accepts configured https non-loopback as productionConfigured', () => {
  const r = resolveMarketingOrigin({ APP_PUBLIC_URL: 'https://www.example.com/app' });
  assert.equal(r.origin, 'https://www.example.com');
  assert.equal(r.productionConfigured, true);
  assert.equal(r.source, 'APP_PUBLIC_URL');
});

test('resolveMarketingOrigin treats localhost APP_PUBLIC_URL as non-production', () => {
  const r = resolveMarketingOrigin({ APP_PUBLIC_URL: 'http://localhost:3000' });
  assert.equal(r.origin, 'http://localhost:3000');
  assert.equal(r.productionConfigured, false);
});

test('absoluteMarketingUrl joins path without inventing a host', () => {
  assert.equal(
    absoluteMarketingUrl('/modules', { APP_PUBLIC_URL: 'https://www.example.com' }),
    'https://www.example.com/modules',
  );
  assert.equal(
    absoluteMarketingUrl('/', { APP_PUBLIC_URL: 'https://www.example.com' }),
    'https://www.example.com/',
  );
});
