import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeClientIp, resolveAuditClientIp } from '../client-ip.js';

test('normalise keeps IPv4 and IPv6 and drops junk', () => {
  assert.equal(normalizeClientIp(' 203.0.113.9 '), '203.0.113.9');
  assert.equal(normalizeClientIp('2001:db8::1'), '2001:db8::1');
  assert.equal(normalizeClientIp('[2001:db8::2]'), '2001:db8::2');
  assert.equal(normalizeClientIp('::ffff:203.0.113.8'), '203.0.113.8');
  assert.equal(normalizeClientIp('not-an-ip'), null);
  assert.equal(normalizeClientIp(''), null);
  assert.equal(normalizeClientIp(null), null);
});

test('a spoofed forwarded header is ignored unless the peer is the trusted loopback proxy', () => {
  const spoofed = resolveAuditClientIp({
    remoteAddress: '198.51.100.20',
    forwardedFor: '203.0.113.9',
    trustLoopbackProxy: true,
  });
  assert.equal(spoofed, '198.51.100.20');

  const untrustedLoopback = resolveAuditClientIp({
    remoteAddress: '127.0.0.1',
    forwardedFor: '203.0.113.9, 2001:db8::9',
    trustLoopbackProxy: false,
  });
  assert.equal(untrustedLoopback, '127.0.0.1');
});

test('the trusted proxy records the last valid forwarded hop', () => {
  const ipv4 = resolveAuditClientIp({
    remoteAddress: '::ffff:127.0.0.1',
    forwardedFor: '1.2.3.4, 203.0.113.50',
    trustLoopbackProxy: true,
  });
  assert.equal(ipv4, '203.0.113.50');

  const ipv6 = resolveAuditClientIp({
    remoteAddress: '::1',
    forwardedFor: 'not-an-ip, 2001:db8::44',
    trustLoopbackProxy: true,
  });
  assert.equal(ipv6, '2001:db8::44');

  const missing = resolveAuditClientIp({
    remoteAddress: '',
    forwardedFor: '203.0.113.9',
    trustLoopbackProxy: true,
  });
  assert.equal(missing, null);
});
