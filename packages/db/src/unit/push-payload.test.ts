import assert from 'node:assert/strict';
import test from 'node:test';
import { TenantAccessError } from '../errors.js';
import { assertGenericPushPayload, genericPushTitle } from '../push.js';

test('generic push titles never copy in-app school-record text', () => {
  assert.equal(genericPushTitle('school_broadcast'), 'New school notice');
  assert.equal(genericPushTitle('chat_message'), 'New school message');
  assert.equal(genericPushTitle('platform_broadcast'), 'New platform notice');
  assert.equal(genericPushTitle('medics'), 'School notice');
});

test('assertGenericPushPayload rejects fees, marks, and lock-screen bodies', () => {
  assertGenericPushPayload({ title: 'New school notice', href: '/app/notifications' });
  assert.throws(
    () => assertGenericPushPayload({ title: 'Fee reminder ₦5000', href: '/app/notifications' }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PUSH_PAYLOAD_PII',
  );
  assert.throws(
    () =>
      assertGenericPushPayload({
        title: 'New school notice',
        href: '/app/notifications',
        body: 'Ada Balogun owes fees',
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PUSH_PAYLOAD_PII',
  );
  assert.throws(
    () => assertGenericPushPayload({ title: 'New school notice', href: 'https://evil.example/x' }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PUSH_PAYLOAD_INVALID',
  );
});
