import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveMonitoringAlertRecipient, runMonitoringAlertDeliveryTest } from './monitoring-alert-mail.js';

test('resolveMonitoringAlertRecipient prefers monitoring row then env', async () => {
  const pool = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes('platform_infra_settings') && params?.[0] === 'monitoring') {
        return {
          rows: [
            {
              key: 'monitoring',
              public_config: { destination: 'central_email', alertEmail: 'alerts@example.com' },
              sealed_secret: null,
              status: 'saved',
              status_detail: '',
              dns_token_matched: false,
              endpoint_reachable: false,
              off_host_recovery_verified: false,
              external_delivery_verified: false,
              updated_at: new Date(),
            },
          ],
        };
      }
      return { rows: [] };
    },
  } as never;

  const to = await resolveMonitoringAlertRecipient(pool);
  assert.equal(to, 'alerts@example.com');
});

test('runMonitoringAlertDeliveryTest fails closed without recipient', async () => {
  const prev = process.env.MAILBOX_ALERTS;
  delete process.env.MAILBOX_ALERTS;
  const pool = {
    query: async () => ({ rows: [] }),
  } as never;
  try {
    const result = await runMonitoringAlertDeliveryTest(pool);
    assert.equal(result.delivered, false);
    assert.match(result.detail, /mailbox configured/i);
  } finally {
    if (prev) process.env.MAILBOX_ALERTS = prev;
  }
});