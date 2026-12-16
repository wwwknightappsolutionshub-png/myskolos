import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildPwaManifest, pwaAudienceForHostname } from './pwa-manifest';
import { serviceWorkerScript } from './pwa-sw-source';

describe('pwa manifest', () => {
  it('keys school start URLs to that school host only', () => {
    const a = buildPwaManifest('http://accept-a.lab.localhost:3000');
    const b = buildPwaManifest('http://accept-b.lab.localhost:3000');
    assert.equal(pwaAudienceForHostname('accept-a.lab.localhost'), 'school');
    assert.equal(a.id, 'http://accept-a.lab.localhost:3000/');
    assert.equal(a.start_url, 'http://accept-a.lab.localhost:3000/welcome');
    assert.equal(b.start_url, 'http://accept-b.lab.localhost:3000/welcome');
    assert.notEqual(a.id, b.id);
    assert.notEqual(a.start_url, b.start_url);
    assert.equal(a.scope, 'http://accept-a.lab.localhost:3000/');
  });

  it('uses marketing start URL on loopback and apex myskolos.com', () => {
    assert.equal(pwaAudienceForHostname('127.0.0.1'), 'marketing');
    assert.equal(pwaAudienceForHostname('myskolos.com'), 'marketing');
    const m = buildPwaManifest('http://127.0.0.1:3000');
    assert.equal(m.start_url, 'http://127.0.0.1:3000/');
    assert.equal(m.short_name, 'MySkolOS');
  });

  it('service worker source refuses /app and /api caches', () => {
    const src = serviceWorkerScript();
    assert.match(src, /\/app\//);
    assert.match(src, /\/api\//);
    assert.match(src, /neverCache/);
    assert.doesNotMatch(src, /localStorage/);
    assert.match(src, /addEventListener\('push'/);
    assert.match(src, /body: ''/);
  });
});
