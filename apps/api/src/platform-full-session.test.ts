import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request } from 'express';
import { rejectLegacyPlatformHeader } from './platform-full-session.js';

test('rejectLegacyPlatformHeader blocks x-platform-session', () => {
  const req = { headers: { 'x-platform-session': 'stolen' } } as unknown as Request;
  assert.throws(() => rejectLegacyPlatformHeader(req), (err: unknown) => {
    return (
      err !== null &&
      typeof err === 'object' &&
      'getResponse' in err &&
      (err as { getResponse: () => unknown }).getResponse() !== undefined
    );
  });
});