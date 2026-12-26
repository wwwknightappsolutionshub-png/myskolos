import type { AlertTestDelivery } from '@myskolos/db';
import type { Pool } from 'pg';
import { dispatchTransactionalEmail } from './email-dispatch.js';
import { mapTransactionalEmailDelivery } from './monitoring-alert-mail.js';

export type EmailSettingsTestDeliveryResponse = AlertTestDelivery & {
  to: string;
  note: string;
};

export async function runEmailSettingsDeliveryTest(
  controlPool: Pool,
  to: string,
): Promise<EmailSettingsTestDeliveryResponse> {
  const stamp = new Date().toISOString();
  const result = await dispatchTransactionalEmail(controlPool, {
    to,
    subject: 'MySkolOS email delivery test',
    text: [
      'This is a delivery test from Platform → Email settings.',
      '',
      `Sent at ${stamp} (UTC). Delivery used your saved mode (disabled / outbox / smtp).`,
      '',
      'If you received this in error, contact your platform operator.',
    ].join('\n'),
    purpose: 'email_settings_delivery_test',
    schoolEnabled: true,
  });
  let delivery = mapTransactionalEmailDelivery(result);
  if (result.status === 'smtp_sent') {
    delivery = {
      ...delivery,
      detail: 'Test email was accepted by the SMTP transport. Check the recipient inbox (and spam).',
    };
  } else if (result.status === 'outbox') {
    delivery = {
      ...delivery,
      detail: 'Test email was written to the Outbox tab. Open Platform → Email → Outbox to inspect.',
    };
  }
  return {
    ...delivery,
    to,
    note: 'Uses saved delivery settings. Outbox mode writes a lab file only; smtp mode uses the configured host and env secret ref.',
  };
}