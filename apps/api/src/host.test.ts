import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { rejectClientDbSelectors, resolveRequestHost } from './host.js';
import type { Request } from 'express';

function fakeReq(partial: { host?: string; xf?: string; remote?: string }): Request {
  return {
    headers: {
      host: partial.host,
      'x-forwarded-host': partial.xf,
    },
    hostname: partial.host?.split(':')[0],
    socket: { remoteAddress: partial.remote ?? '127.0.0.1' },
  } as unknown as Request;
}

test('resolveRequestHost prefers forwarded host from loopback proxy', () => {
  const host = resolveRequestHost(
    fakeReq({ host: '127.0.0.1:4000', xf: 'school-a.test.localhost' }),
    undefined,
    {
      trustedHostSuffix: '.localhost',
    },
  );
  assert.equal(host, 'school-a.test.localhost');
});

test('resolveRequestHost rejects forwarded host from non-loopback peer', () => {
  assert.throws(
    () =>
      resolveRequestHost(
        fakeReq({ host: '127.0.0.1:4000', xf: 'school-a.test.localhost', remote: '203.0.113.9' }),
        undefined,
        { trustedHostSuffix: '.localhost' },
      ),
    (err: unknown) => err instanceof ForbiddenException,
  );
});

test('resolveRequestHost rejects Host vs X-Forwarded-Host mismatch for tenant hosts', () => {
  assert.throws(
    () =>
      resolveRequestHost(
        fakeReq({
          host: 'school-a.test.localhost:3000',
          xf: 'school-b.test.localhost',
          remote: '127.0.0.1',
        }),
        undefined,
        { trustedHostSuffix: '.localhost' },
      ),
    (err: unknown) => err instanceof ForbiddenException,
  );
});

test('resolveRequestHost fails closed when host missing', () => {
  assert.throws(
    () => resolveRequestHost(fakeReq({}), undefined, { trustedHostSuffix: '.localhost' }),
    (err: unknown) => err instanceof ForbiddenException,
  );
});

test('resolveRequestHost rejects injected Host characters', () => {
  assert.throws(
    () =>
      resolveRequestHost(fakeReq({ host: 'school-a.test.localhost/@evil' }), undefined, {
        trustedHostSuffix: '.localhost',
      }),
    (err: unknown) => err instanceof ForbiddenException,
  );
});

test('rejectClientDbSelectors blocks connection overrides', () => {
  assert.throws(
    () => rejectClientDbSelectors({ databaseUrl: 'postgres://evil/evil' }),
    (err: unknown) => err instanceof ForbiddenException,
  );
  assert.doesNotThrow(() => rejectClientDbSelectors({ email: 'a@b.test', password: 'x' }));
});
