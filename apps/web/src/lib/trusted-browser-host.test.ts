import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HostUntrustedError, resolveTrustedBrowserHost } from './trusted-browser-host.js';

test('accepts school hosts under TRUSTED_HOST_SUFFIX', () => {
  const resolved = resolveTrustedBrowserHost('school-a.test.localhost:3000', 'http', {
    TRUSTED_HOST_SUFFIX: '.localhost',
  });
  assert.equal(resolved.hostname, 'school-a.test.localhost');
  assert.equal(resolved.origin, 'http://school-a.test.localhost:3000');
});

test('rejects untrusted Host that is not suffix or allowlist', () => {
  assert.throws(
    () =>
      resolveTrustedBrowserHost('evil.example', 'http', {
        TRUSTED_HOST_SUFFIX: '.localhost',
        WEB_ORIGIN_ALLOWLIST: 'http://school-a.test.localhost:3000',
      }),
    (err: unknown) => err instanceof HostUntrustedError,
  );
});

test('rejects injected Host characters', () => {
  assert.throws(
    () => resolveTrustedBrowserHost('school-a.test.localhost/@evil', 'http'),
    (err: unknown) => err instanceof HostUntrustedError,
  );
});

test('accepts origin allowlist even if suffix differs', () => {
  const resolved = resolveTrustedBrowserHost('app.example.test:3000', 'https', {
    TRUSTED_HOST_SUFFIX: '.localhost',
    WEB_ORIGIN_ALLOWLIST: 'https://app.example.test:3000',
  });
  assert.equal(resolved.origin, 'https://app.example.test:3000');
});
