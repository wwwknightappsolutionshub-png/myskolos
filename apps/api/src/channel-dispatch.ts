import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Pool } from 'pg';
import {
  getPlatformMessagingSettings,
  loadPlatformMessagingSecrets,
  resolveSecretRef,
  tenantChannelAvailability,
} from '@myskolos/db';
import { createLogger } from '@myskolos/observability';

const log = createLogger('channel-dispatch');

const SMS_OUTBOX_ID = /^[A-Za-z0-9._-]+\.json$/;
const SMS_OUTBOX_NOTE = 'Lab SMS outbox listing — not production SMS delivery evidence';
const SMS_OUTBOX_LIST_LIMIT = 50;

export type ChannelSendResult =
  | { status: 'sent'; provider: string }
  | { status: 'outbox'; provider: 'outbox' }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; code: string; message: string };

function smsOutboxRoot(): string {
  const base = process.env.PRIVATE_FILE_ROOT?.trim() || join(process.cwd(), '.data', 'private-files');
  return join(base, 'sms-outbox');
}

export function parseSmsOutboxId(raw: string): string | null {
  const id = String(raw ?? '').trim();
  if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) return null;
  if (!SMS_OUTBOX_ID.test(id)) return null;
  if (basename(id) !== id) return null;
  return id;
}

export type SmsOutboxListItem = {
  id: string;
  createdAt: string | null;
  purpose: string | null;
  to: string | null;
  senderId: string | null;
};

function writeSmsOutbox(input: {
  to: string;
  text: string;
  purpose: string;
  senderId: string | null;
  tenantId: string;
}): { status: 'outbox'; provider: 'outbox' } {
  const dir = smsOutboxRoot();
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const id = `${stamp}-${input.purpose.replace(/[^a-z0-9_-]/gi, '_')}.json`;
  const path = join(dir, id);
  writeFileSync(
    path,
    `${JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        purpose: input.purpose,
        tenantId: input.tenantId,
        senderId: input.senderId,
        to: input.to,
        text: input.text,
        note: 'OUTBOX ONLY — not production SMS delivery evidence',
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  log.info({ purpose: input.purpose, path }, 'sms_outbox_written');
  return { status: 'outbox', provider: 'outbox' };
}

function readSmsOutboxJson(id: string): Record<string, unknown> | null {
  const safe = parseSmsOutboxId(id);
  if (!safe) return null;
  const full = join(smsOutboxRoot(), safe);
  if (!existsSync(full)) return null;
  try {
    return JSON.parse(readFileSync(full, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function mapSmsOutboxMeta(id: string, parsed: Record<string, unknown>): SmsOutboxListItem {
  return {
    id,
    createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : null,
    purpose: typeof parsed.purpose === 'string' ? parsed.purpose : null,
    to: typeof parsed.to === 'string' ? parsed.to : null,
    senderId: typeof parsed.senderId === 'string' ? parsed.senderId : null,
  };
}

export function listSmsOutbox(limit = SMS_OUTBOX_LIST_LIMIT): {
  items: SmsOutboxListItem[];
  note: string;
} {
  const dir = smsOutboxRoot();
  if (!existsSync(dir)) return { items: [], note: SMS_OUTBOX_NOTE };
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((name) => parseSmsOutboxId(name));
  } catch {
    return { items: [], note: SMS_OUTBOX_NOTE };
  }
  names.sort((a, b) => b.localeCompare(a));
  const items: SmsOutboxListItem[] = [];
  for (const name of names) {
    if (items.length >= limit) break;
    const parsed = readSmsOutboxJson(name);
    if (!parsed) continue;
    items.push(mapSmsOutboxMeta(name, parsed));
  }
  return { items, note: SMS_OUTBOX_NOTE };
}

export function readSmsOutboxMessage(rawId: string):
  | { status: 'invalid' }
  | { status: 'not_found' }
  | {
      status: 'ok';
      item: SmsOutboxListItem & { text: string | null; note: string };
    } {
  const safe = parseSmsOutboxId(rawId);
  if (!safe) return { status: 'invalid' };
  const parsed = readSmsOutboxJson(safe);
  if (!parsed) return { status: 'not_found' };
  return {
    status: 'ok',
    item: {
      ...mapSmsOutboxMeta(safe, parsed),
      text: typeof parsed.text === 'string' ? parsed.text : null,
      note: SMS_OUTBOX_NOTE,
    },
  };
}

async function postJson(
  url: string,
  secret: string,
  body: Record<string, string>,
): Promise<{ ok: boolean; status: number }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify(body),
  });
  return { ok: res.status >= 200 && res.status < 300, status: res.status };
}

export async function dispatchLiveSms(
  controlPool: Pool,
  tenantId: string,
  toPhone: string,
  text: string,
  purpose: string,
  schoolEnabled?: boolean,
): Promise<ChannelSendResult> {
  const to = toPhone.trim();
  if (!to) return { status: 'skipped', reason: 'no_recipient' };
  if (schoolEnabled === false) return { status: 'skipped', reason: 'Disabled by school' };
  const avail = await tenantChannelAvailability(controlPool, tenantId);
  if (!avail.sms) return { status: 'skipped', reason: avail.reasonSms };
  const settings = await getPlatformMessagingSettings(controlPool);
  const secrets = await loadPlatformMessagingSecrets(controlPool);
  try {
    if (settings.smsAdapter === 'outbox') {
      return writeSmsOutbox({
        to,
        text,
        purpose,
        senderId: settings.smsSenderId,
        tenantId,
      });
    }
    if (settings.smsAdapter === 'twilio') {
      const sidRef = secrets.smsAccountSidRef;
      const tokenRef = secrets.smsAuthSecretRef;
      if (!sidRef || !tokenRef) return { status: 'skipped', reason: 'SMS not provisioned' };
      const sid = resolveSecretRef(sidRef);
      const token = resolveSecretRef(tokenRef);
      const from = settings.smsSenderId?.trim();
      if (!from) return { status: 'skipped', reason: 'SMS not provisioned' };
      const params = new URLSearchParams({ To: to, Body: text });
      if (from.startsWith('MG')) params.set('MessagingServiceSid', from);
      else params.set('From', from);
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: params,
        },
      );
      if (!res.ok) {
        log.error({ purpose, status: res.status }, 'twilio_sms_failed');
        return { status: 'failed', code: 'SMS_PROVIDER_FAILED', message: 'Twilio rejected the message' };
      }
      return { status: 'sent', provider: 'twilio' };
    }
    if (settings.smsAdapter === 'custom_http') {
      const url = settings.smsCustomUrl?.trim();
      const secretRef = secrets.smsCustomSecretRef;
      if (!url || !secretRef) return { status: 'skipped', reason: 'SMS not provisioned' };
      const secret = resolveSecretRef(secretRef);
      const posted = await postJson(url, secret, {
        to,
        text,
        senderId: settings.smsSenderId ?? '',
        purpose,
      });
      if (!posted.ok) {
        return { status: 'failed', code: 'SMS_PROVIDER_FAILED', message: `HTTP ${posted.status}` };
      }
      return { status: 'sent', provider: 'custom_http' };
    }
    return { status: 'skipped', reason: 'SMS not provisioned' };
  } catch (err) {
    log.error({ err: String(err), purpose }, 'sms_dispatch_failed');
    return { status: 'failed', code: 'SMS_DISPATCH_FAILED', message: 'SMS send failed' };
  }
}

export async function dispatchLiveWhatsApp(
  controlPool: Pool,
  tenantId: string,
  toPhone: string,
  text: string,
  purpose: string,
  schoolEnabled?: boolean,
): Promise<ChannelSendResult> {
  const to = toPhone.trim();
  if (!to) return { status: 'skipped', reason: 'no_recipient' };
  if (schoolEnabled === false) return { status: 'skipped', reason: 'Disabled by school' };
  const avail = await tenantChannelAvailability(controlPool, tenantId);
  if (!avail.whatsapp) return { status: 'skipped', reason: avail.reasonWhatsapp };
  const settings = await getPlatformMessagingSettings(controlPool);
  const secrets = await loadPlatformMessagingSecrets(controlPool);
  const url = settings.waCustomUrl?.trim();
  const secretRef = secrets.waCustomSecretRef;
  if (!url || !secretRef) return { status: 'skipped', reason: 'WhatsApp not provisioned' };
  try {
    const secret = resolveSecretRef(secretRef);
    const posted = await postJson(url, secret, { to, text, purpose });
    if (!posted.ok) {
      return { status: 'failed', code: 'WA_PROVIDER_FAILED', message: `HTTP ${posted.status}` };
    }
    return { status: 'sent', provider: 'custom_http' };
  } catch (err) {
    log.error({ err: String(err), purpose }, 'wa_dispatch_failed');
    return { status: 'failed', code: 'WA_DISPATCH_FAILED', message: 'WhatsApp send failed' };
  }
}

const PUSH_OUTBOX_ID = /^[A-Za-z0-9._-]+\.json$/;
const PUSH_OUTBOX_NOTE = 'Lab Web Push outbox listing — not production device delivery evidence';
const PUSH_OUTBOX_LIST_LIMIT = 50;

function pushOutboxRoot(): string {
  const base = process.env.PRIVATE_FILE_ROOT?.trim() || join(process.cwd(), '.data', 'private-files');
  return join(base, 'push-outbox');
}

export function parsePushOutboxId(raw: string): string | null {
  const id = String(raw ?? '').trim();
  if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) return null;
  if (!PUSH_OUTBOX_ID.test(id)) return null;
  if (basename(id) !== id) return null;
  return id;
}

export type PushOutboxListItem = {
  id: string;
  createdAt: string | null;
  purpose: string | null;
  tenantId: string | null;
  accountId: string | null;
  title: string | null;
};

function writePushOutbox(input: {
  tenantId: string;
  accountId: string;
  purpose: string;
  title: string;
  href: string;
}): { status: 'outbox'; provider: 'outbox' } {
  const dir = pushOutboxRoot();
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const id = `${stamp}-${input.purpose.replace(/[^a-z0-9_-]/gi, '_')}.json`;
  const path = join(dir, id);
  writeFileSync(
    path,
    `${JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        purpose: input.purpose,
        tenantId: input.tenantId,
        accountId: input.accountId,
        title: input.title,
        href: input.href,
        note: 'OUTBOX ONLY — not production Web Push delivery evidence',
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  log.info({ purpose: input.purpose, path }, 'push_outbox_written');
  return { status: 'outbox', provider: 'outbox' };
}

function readPushOutboxJson(id: string): Record<string, unknown> | null {
  const safe = parsePushOutboxId(id);
  if (!safe) return null;
  const full = join(pushOutboxRoot(), safe);
  if (!existsSync(full)) return null;
  try {
    return JSON.parse(readFileSync(full, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function mapPushOutboxMeta(id: string, parsed: Record<string, unknown>): PushOutboxListItem {
  return {
    id,
    createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : null,
    purpose: typeof parsed.purpose === 'string' ? parsed.purpose : null,
    tenantId: typeof parsed.tenantId === 'string' ? parsed.tenantId : null,
    accountId: typeof parsed.accountId === 'string' ? parsed.accountId : null,
    title: typeof parsed.title === 'string' ? parsed.title : null,
  };
}

export function listPushOutboxFiles(limit = PUSH_OUTBOX_LIST_LIMIT): {
  items: PushOutboxListItem[];
  note: string;
} {
  const dir = pushOutboxRoot();
  if (!existsSync(dir)) return { items: [], note: PUSH_OUTBOX_NOTE };
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((name) => parsePushOutboxId(name));
  } catch {
    return { items: [], note: PUSH_OUTBOX_NOTE };
  }
  names.sort((a, b) => b.localeCompare(a));
  const items: PushOutboxListItem[] = [];
  for (const name of names) {
    if (items.length >= limit) break;
    const parsed = readPushOutboxJson(name);
    if (!parsed) continue;
    items.push(mapPushOutboxMeta(name, parsed));
  }
  return { items, note: PUSH_OUTBOX_NOTE };
}

export function readPushOutboxMessage(rawId: string):
  | { status: 'invalid' }
  | { status: 'not_found' }
  | {
      status: 'ok';
      item: PushOutboxListItem & { href: string | null; note: string };
    } {
  const safe = parsePushOutboxId(rawId);
  if (!safe) return { status: 'invalid' };
  const parsed = readPushOutboxJson(safe);
  if (!parsed) return { status: 'not_found' };
  return {
    status: 'ok',
    item: {
      ...mapPushOutboxMeta(safe, parsed),
      href: typeof parsed.href === 'string' ? parsed.href : null,
      note: PUSH_OUTBOX_NOTE,
    },
  };
}

export async function dispatchLabPush(
  controlPool: Pool,
  tenantId: string,
  accountId: string,
  purpose: string,
): Promise<ChannelSendResult> {
  const settings = await getPlatformMessagingSettings(controlPool);
  if (!settings.pushPlatformEnabled || settings.pushAdapter === 'none') {
    return { status: 'skipped', reason: 'Push not provisioned' };
  }
  if (settings.pushAdapter === 'web_push' && (!settings.vapidPublicKey || !settings.vapidPrivateConfigured)) {
    return { status: 'failed', code: 'PUSH_VAPID_INCOMPLETE', message: 'Web Push VAPID keys are incomplete' };
  }
  if (settings.pushAdapter === 'web_push') {
    return { status: 'skipped', reason: 'Web Push live protocol send is not claimed on Target A' };
  }
  return writePushOutbox({
    tenantId,
    accountId,
    purpose,
    title: 'New platform notice',
    href: '/app/notifications',
  });
}
