import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChatThreadCreateSchema, QuietHoursPatchSchema } from './messaging.js';

test('chat thread create accepts office destination without peer', () => {
  const office = ChatThreadCreateSchema.parse({
    subject: 'Fees question',
    destination: 'office',
  });
  assert.equal(office.destination, 'office');
  const direct = ChatThreadCreateSchema.parse({
    subject: 'Hello',
    peerAccountId: '11111111-1111-4111-8111-111111111111',
  });
  assert.equal(direct.peerAccountId, '11111111-1111-4111-8111-111111111111');
});

test('quiet hours patch is strict and rejects a zero-length window', () => {
  QuietHoursPatchSchema.parse({ enabled: true, startsAt: '21:00', endsAt: '06:00' });
  assert.throws(() => QuietHoursPatchSchema.parse({ startsAt: '21:00', endsAt: '21:00' }));
  assert.throws(() => QuietHoursPatchSchema.parse({ extra: true }));
  assert.throws(() => QuietHoursPatchSchema.parse({}));
});
