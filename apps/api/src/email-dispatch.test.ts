import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildMagicLinkEmail,
  buildOwnerWelcomeEmail,
  buildPasswordResetEmail,
  buildPlatformPasswordResetEmail,
  buildStaffWelcomeEmail,
  dispatchTransactionalEmail,
  listEmailOutbox,
  parseOutboxId,
  readEmailOutboxMessage,
} from './email-dispatch.js';

test('buildPasswordResetEmail uses https for non-loopback hosts', () => {
  const mail = buildPasswordResetEmail({
    schoolHost: 'school-a.example.test',
    token: 'tok_test_value',
  });
  assert.match(mail.text, /https:\/\/school-a\.example\.test\/welcome\/reset\?token=tok_test_value/);
  assert.ok(!mail.text.includes('http://school-a'));
});

test('buildPasswordResetEmail uses http for localhost', () => {
  const mail = buildPasswordResetEmail({ schoolHost: 'localhost:3000', token: 'abc' });
  assert.match(mail.text, /http:\/\/localhost:3000\/welcome\/reset\?token=abc/);
});

test('buildPlatformPasswordResetEmail points at engine welcome reset', () => {
  const mail = buildPlatformPasswordResetEmail({
    appPublicUrl: 'https://myskolos.com',
    token: 'plat_tok',
    ttlMinutes: 15,
  });
  assert.match(mail.text, /https:\/\/myskolos\.com\/engine\/welcome\/reset\?token=plat_tok/);
  assert.match(mail.text, /MFA stays enabled/i);
});

test('buildMagicLinkEmail points at /login/magic', () => {
  const mail = buildMagicLinkEmail({
    schoolHost: 'school-a.example.test',
    token: 'magic_tok',
  });
  assert.match(mail.text, /https:\/\/school-a\.example\.test\/welcome\/magic\?token=magic_tok/);
  assert.match(mail.text, /authenticator/i);
});

test('buildStaffWelcomeEmail points at staff invitation password page', () => {
  const mail = buildStaffWelcomeEmail({
    schoolHost: 'accept-a.lab.localhost:3000',
    staffName: 'Ada Okafor',
    roleLabel: 'Teacher',
    token: 'staff_tok',
  });
  assert.match(mail.subject, /Welcome to MySkolOS/i);
  assert.match(
    mail.text,
    /http:\/\/accept-a\.lab\.localhost:3000\/staff\/invitations\/staff_tok/,
  );
  assert.match(mail.text, /Ada Okafor/);
  assert.match(mail.text, /Teacher/);
});

test('buildOwnerWelcomeEmail points at /login/activate', () => {
  const mail = buildOwnerWelcomeEmail({
    schoolHost: 'sunrise.test.localhost',
    schoolName: 'Sunrise Academy',
    ownerName: 'Ada',
    token: 'invite_tok',
  });
  assert.match(mail.subject, /Welcome to MySkolOS/i);
  assert.match(
    mail.text,
    /http:\/\/sunrise\.test\.localhost\/welcome\/activate\?token=invite_tok/,
  );
  assert.match(mail.text, /Ada/);
});

test('dispatchTransactionalEmail skips when settings mode is disabled', async () => {
  const pool = {
    query: async () => ({
      rows: [
        {
          mode: 'disabled',
          from_address: null,
          smtp_host: null,
          smtp_port: null,
          smtp_user: null,
          smtp_password_secret_ref: null,
          smtp_secure: true,
          updated_at: new Date().toISOString(),
          updated_by_platform_account_id: null,
        },
      ],
    }),
  };
  const result = await dispatchTransactionalEmail(pool as never, {
    to: 'user@example.test',
    subject: 't',
    text: 'body',
    purpose: 'password_reset',
  });
  assert.deepEqual(result, { status: 'skipped', reason: 'disabled' });
});

test('school notice switch does not block password reset, and platform disable does not pretend delivery', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-email-recovery-'));
  process.env.PRIVATE_FILE_ROOT = dir;
  const pool = {
    query: async () => ({
      rows: [
        {
          mode: 'outbox',
          from_address: 'noreply@test.local',
          smtp_host: null,
          smtp_port: null,
          smtp_user: null,
          smtp_password_secret_ref: null,
          smtp_secure: true,
          updated_at: new Date().toISOString(),
          updated_by_platform_account_id: null,
        },
      ],
    }),
  };
  const reset = await dispatchTransactionalEmail(pool as never, {
    to: 'user@example.test',
    subject: 'Reset',
    text: 'link',
    purpose: 'password_reset',
    schoolEnabled: false,
    tenantId: '00000000-0000-4000-8000-000000000001',
  });
  assert.equal(reset.status, 'outbox');
  const notice = await dispatchTransactionalEmail(pool as never, {
    to: 'user@example.test',
    subject: 'Notice',
    text: 'hello',
    purpose: 'announcement_family',
    schoolEnabled: false,
  });
  assert.deepEqual(notice, { status: 'skipped', reason: 'disabled_by_school' });
  rmSync(dir, { recursive: true, force: true });
});

test('dispatchTransactionalEmail outbox writes file without claiming SMTP', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-email-'));
  process.env.PRIVATE_FILE_ROOT = dir;
  try {
    const pool = {
      query: async () => ({
        rows: [
          {
            mode: 'outbox',
            from_address: 'noreply@test.local',
            smtp_host: null,
            smtp_port: null,
            smtp_user: null,
            smtp_password_secret_ref: null,
            smtp_secure: true,
            updated_at: new Date().toISOString(),
            updated_by_platform_account_id: null,
          },
        ],
      }),
    };
    const result = await dispatchTransactionalEmail(pool as never, {
      to: 'user@example.test',
      subject: 'Reset',
      text: 'token-in-body-for-outbox-only',
      purpose: 'password_reset',
    });
    assert.equal(result.status, 'outbox');
    if (result.status !== 'outbox') return;
    const raw = readFileSync(result.path, 'utf8');
    assert.match(raw, /OUTBOX ONLY/);
    assert.match(raw, /user@example\.test/);

    const listed = listEmailOutbox();
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0]?.purpose, 'password_reset');
    assert.equal(listed.items[0]?.to, 'user@example.test');
    assert.ok(!JSON.stringify(listed.items[0]).includes('token-in-body'));
    const opened = readEmailOutboxMessage(listed.items[0]!.id);
    assert.equal(opened.status, 'ok');
    if (opened.status === 'ok') {
      assert.match(opened.item.text ?? '', /token-in-body-for-outbox-only/);
    }
  } finally {
    delete process.env.PRIVATE_FILE_ROOT;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parseOutboxId rejects path traversal', () => {
  assert.equal(parseOutboxId('../secrets.json'), null);
  assert.equal(parseOutboxId('a/b.json'), null);
  assert.equal(parseOutboxId('ok-file.json'), 'ok-file.json');
});

test('readEmailOutboxMessage rejects unknown and traversal ids', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-email-'));
  process.env.PRIVATE_FILE_ROOT = dir;
  try {
    assert.equal(readEmailOutboxMessage('../x.json').status, 'invalid');
    assert.equal(readEmailOutboxMessage('missing.json').status, 'not_found');
  } finally {
    delete process.env.PRIVATE_FILE_ROOT;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dispatchTransactionalEmail smtp without host fails closed', async () => {
  const pool = {
    query: async () => ({
      rows: [
        {
          mode: 'smtp',
          from_address: 'noreply@test.local',
          smtp_host: null,
          smtp_port: null,
          smtp_user: null,
          smtp_password_secret_ref: null,
          smtp_secure: true,
          updated_at: new Date().toISOString(),
          updated_by_platform_account_id: null,
        },
      ],
    }),
  };
  const result = await dispatchTransactionalEmail(pool as never, {
    to: 'user@example.test',
    subject: 't',
    text: 'body',
    purpose: 'password_reset',
  });
  assert.equal(result.status, 'failed');
  if (result.status === 'failed') {
    assert.equal(result.code, 'EMAIL_SMTP_INCOMPLETE');
  }
});
