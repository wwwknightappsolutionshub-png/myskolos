import { monitoringAlertMailbox } from '@myskolos/contracts';
import { readMonitoringAlertEmail, type AlertTestDelivery } from '@myskolos/db';
import type { Pool } from 'pg';
import { dispatchTransactionalEmail, type DispatchResult } from './email-dispatch.js';

function mapDispatch(result: DispatchResult): AlertTestDelivery {
  if (result.status === 'smtp_sent') {
    return {
      delivered: true,
      channel: 'smtp',
      detail: 'Test alert was accepted by the SMTP transport.',
    };
  }
  if (result.status === 'outbox') {
    return {
      delivered: true,
      channel: 'outbox',
      detail: 'Test alert was written to the platform email outbox (lab sink — verify path on host).',
    };
  }
  if (result.status === 'skipped') {
    return {
      delivered: false,
      channel: 'none',
      detail: `Delivery skipped (${result.reason}). Configure PLATFORM_EMAIL_MODE/SMTP or use outbox mode.`,
    };
  }
  return {
    delivered: false,
    channel: 'none',
    detail: result.message || result.code || 'Delivery failed',
  };
}

export async function resolveMonitoringAlertRecipient(controlPool: Pool): Promise<string | null> {
  const fromDb = await readMonitoringAlertEmail(controlPool);
  if (fromDb) return fromDb;
  return monitoringAlertMailbox();
}

export async function dispatchMonitoringAlertEmail(
  controlPool: Pool,
  input: { subject: string; text: string; purpose: string },
): Promise<AlertTestDelivery> {
  const to = await resolveMonitoringAlertRecipient(controlPool);
  if (!to) {
    return {
      delivered: false,
      channel: 'none',
      detail: 'No alert mailbox configured (set MAILBOX_ALERTS or monitoring.alertEmail).',
    };
  }
  const result = await dispatchTransactionalEmail(controlPool, {
    to,
    subject: input.subject,
    text: input.text,
    purpose: input.purpose,
    schoolEnabled: true,
  });
  return mapDispatch(result);
}

export async function runMonitoringAlertDeliveryTest(controlPool: Pool): Promise<AlertTestDelivery> {
  const stamp = new Date().toISOString();
  return dispatchMonitoringAlertEmail(controlPool, {
    purpose: 'monitoring_alert_test',
    subject: 'MySkolOS monitoring alert test',
    text: `This is a monitoring delivery test from the Platform Control Centre at ${stamp}. If you received this in error, contact your platform operator.`,
  });
}