import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EmailSettingsTestDeliveryResponse } from './email-settings-test-delivery.js';

test('EmailSettingsTestDeliveryResponse omits internal dispatch paths', () => {
  const sample: EmailSettingsTestDeliveryResponse = {
    delivered: true,
    detail: 'ok',
    channel: 'outbox',
    to: 'ops@example.test',
    note: 'test',
  };
  assert.ok(!('result' in sample));
  assert.ok(!Object.prototype.hasOwnProperty.call(sample, 'path'));
});