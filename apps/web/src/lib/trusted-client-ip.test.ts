import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveTrustedClientIp } from './trusted-client-ip';

test('resolveTrustedClientIp ignores spoofed first XFF hop when peer is not loopback', () => {
  const ip = resolveTrustedClientIp({
    remoteAddress: '203.0.113.10',
    forwardedFor: '198.51.100.1, 203.0.113.10',
    trustLoopbackProxy: true,
  });
  assert.equal(ip, '203.0.113.10');
});

test('resolveTrustedClientIp uses proxy-appended client IP when peer is loopback', () => {
  const ip = resolveTrustedClientIp({
    remoteAddress: '127.0.0.1',
    forwardedFor: '198.51.100.1, 203.0.113.55',
    trustLoopbackProxy: true,
  });
  assert.equal(ip, '203.0.113.55');
});