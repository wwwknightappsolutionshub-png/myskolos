import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyPwaRequest, pwaMayCacheAsStatic, pwaNeverCachePath } from './pwa-cache-policy';

describe('pwa cache policy', () => {
  it('never caches school app, APIs, login, or platform', () => {
    assert.equal(pwaNeverCachePath('/app'), true);
    assert.equal(pwaNeverCachePath('/app/fees'), true);
    assert.equal(pwaNeverCachePath('/api/v1/auth/session'), true);
    assert.equal(pwaNeverCachePath('/welcome'), true);
    assert.equal(pwaNeverCachePath('/platform/tenants'), true);
    assert.equal(pwaNeverCachePath('/offline'), false);
    assert.equal(pwaNeverCachePath('/pwa/icon-192.png'), false);
  });

  it('allows only public static and the offline page as cacheable', () => {
    assert.equal(pwaMayCacheAsStatic('/offline'), true);
    assert.equal(pwaMayCacheAsStatic('/pwa/icon-512.png'), true);
    assert.equal(pwaMayCacheAsStatic('/_next/static/chunks/app.js'), true);
    assert.equal(pwaMayCacheAsStatic('/'), false);
    assert.equal(pwaMayCacheAsStatic('/app/attendance'), false);
  });

  it('isolates origins and keeps school HTML network-only', () => {
    const a = 'http://accept-a.lab.localhost:3000';
    const b = 'http://accept-b.lab.localhost:3000';
    assert.equal(classifyPwaRequest(`${a}/pwa/icon-192.png`, a), 'static-cache');
    assert.equal(classifyPwaRequest(`${b}/pwa/icon-192.png`, a), 'network-only');
    assert.equal(classifyPwaRequest(`${a}/app/students`, a), 'network-only');
    assert.equal(classifyPwaRequest(`${a}/api/v1/school/me`, a), 'network-only');
    assert.equal(classifyPwaRequest(`${a}/`, a), 'network-only');
    assert.equal(classifyPwaRequest(`${a}/offline`, a), 'static-cache');
  });
});
