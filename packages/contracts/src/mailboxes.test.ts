import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  marketingContactMailbox,
  monitoringAlertMailbox,
  systemFromMailbox,
  tenantSupportMailto,
} from './mailboxes.js';

test('mailbox helpers read validated env addresses', () => {
  const env = {
    MAILBOX_CONNECT: 'connect@myskolos.com',
    MAILBOX_NOREPLY: 'noreply@myskolos.com',
    MAILBOX_SUPPORT: 'support@myskolos.com',
    MAILBOX_ALERTS: 'alerts@myskolos.com',
  };
  assert.equal(marketingContactMailbox(env), 'connect@myskolos.com');
  assert.equal(systemFromMailbox(env), 'noreply@myskolos.com');
  assert.equal(tenantSupportMailto(env), 'mailto:support@myskolos.com');
  assert.equal(monitoringAlertMailbox(env), 'alerts@myskolos.com');
});