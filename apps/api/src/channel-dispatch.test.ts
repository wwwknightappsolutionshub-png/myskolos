import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  dispatchLabPush,
  dispatchLiveSms,
  listPushOutboxFiles,
  listSmsOutbox,
  parsePushOutboxId,
  parseSmsOutboxId,
  readPushOutboxMessage,
  readSmsOutboxMessage,
} from './channel-dispatch.js';

test('parseSmsOutboxId rejects path traversal', () => {
  assert.equal(parseSmsOutboxId('../secrets.json'), null);
  assert.equal(parseSmsOutboxId('a/b.json'), null);
  assert.equal(parseSmsOutboxId('ok-file.json'), 'ok-file.json');
});

test('dispatchLiveSms outbox writes file without calling a vendor', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-sms-'));
  process.env.PRIVATE_FILE_ROOT = dir;
  try {
    const pool = {
      query: async (sql: string) => {
        if (String(sql).includes('FROM platform_messaging_settings')) {
          return {
            rows: [
              {
                sms_adapter: 'outbox',
                sms_platform_enabled: true,
                sms_sender_id: 'MYSKOLOS',
                sms_account_sid_sealed: null,
                sms_auth_secret_ref_sealed: null,
                sms_custom_url: null,
                sms_custom_secret_ref_sealed: null,
                wa_platform_enabled: false,
                wa_custom_url: null,
                wa_custom_secret_ref_sealed: null,
                updated_at: new Date().toISOString(),
              },
            ],
          };
        }
        if (String(sql).includes('FROM tenants t')) {
          return {
            rows: [
              {
                tenant_sms: true,
                tenant_wa: false,
                plan_sms: true,
                plan_wa: false,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };
    const result = await dispatchLiveSms(
      pool as never,
      '11111111-1111-4111-8111-111111111111',
      '+2348011111111',
      'Wave 7 lab SMS',
      'platform_sms_test',
    );
    assert.equal(result.status, 'outbox');
    const listed = listSmsOutbox();
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0]?.to, '+2348011111111');
    assert.ok(!JSON.stringify(listed.items[0]).includes('Wave 7 lab SMS'));
    const opened = readSmsOutboxMessage(listed.items[0]!.id);
    assert.equal(opened.status, 'ok');
    if (opened.status === 'ok') {
      assert.match(opened.item.text ?? '', /Wave 7 lab SMS/);
    }
  } finally {
    delete process.env.PRIVATE_FILE_ROOT;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parsePushOutboxId rejects path traversal', () => {
  assert.equal(parsePushOutboxId('../secrets.json'), null);
  assert.equal(parsePushOutboxId('ok-file.json'), 'ok-file.json');
});

test('dispatchLabPush outbox writes generic title without a vendor', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-push-'));
  process.env.PRIVATE_FILE_ROOT = dir;
  try {
    const pool = {
      query: async () => ({
        rows: [
          {
            sms_adapter: 'none',
            sms_platform_enabled: false,
            push_adapter: 'outbox',
            push_platform_enabled: true,
            vapid_public_key: null,
            vapid_private_secret_ref_sealed: null,
            vapid_subject: null,
            updated_at: new Date().toISOString(),
          },
        ],
      }),
    };
    const result = await dispatchLabPush(
      pool as never,
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      'platform_push_test',
    );
    assert.equal(result.status, 'outbox');
    const listed = listPushOutboxFiles();
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0]?.title, 'New platform notice');
    const opened = readPushOutboxMessage(listed.items[0]!.id);
    assert.equal(opened.status, 'ok');
    if (opened.status === 'ok') {
      assert.equal(opened.item.href, '/app/notifications');
    }
  } finally {
    delete process.env.PRIVATE_FILE_ROOT;
    rmSync(dir, { recursive: true, force: true });
  }
});
