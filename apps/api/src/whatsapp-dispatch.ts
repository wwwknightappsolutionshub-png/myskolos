/**
 * WhatsApp welcome dispatch (OD-09).
 * Target A: file outbox under PRIVATE_FILE_ROOT/whatsapp-outbox — NOT a live WhatsApp Business API claim.
 * Production WhatsApp vendor remains OPEN in docs/17.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { createLogger } from '@myskolos/observability';
import { dispatchLiveWhatsApp } from './channel-dispatch.js';

const log = createLogger('whatsapp-dispatch');

export type WhatsAppDispatchResult =
  | { status: 'skipped'; reason: 'no_recipient' | 'disabled' | string }
  | { status: 'outbox'; path: string }
  | { status: 'sent'; provider: string }
  | { status: 'failed'; code: string; message: string };

function outboxRoot(): string {
  const base = process.env.PRIVATE_FILE_ROOT?.trim() || join(process.cwd(), '.data', 'private-files');
  return join(base, 'whatsapp-outbox');
}

export function buildOwnerWelcomeWhatsApp(input: {
  schoolHost: string;
  schoolName: string;
  ownerName: string;
  token: string;
}): string {
  const host = input.schoolHost.replace(/\/$/, '');
  const scheme = host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https';
  const base = host.includes('://') ? host : `${scheme}://${host}`;
  const url = `${base}/login/activate?token=${encodeURIComponent(input.token)}`;
  return [
    `Welcome to MySkolOS, ${input.ownerName}!`,
    `"${input.schoolName}" is ready.`,
    `Create your password: ${url}`,
    'Link expires in 7 days. Do not share it.',
  ].join('\n');
}

/** Lab/outbox WhatsApp sink. Set WHATSAPP_DISPATCH=disabled to skip. */
export async function dispatchWhatsAppOutbox(message: {
  toPhone: string;
  text: string;
  purpose: string;
  tenantId?: string | null;
  controlPool?: Pool;
  /** School's own WhatsApp switch. Omit for platform-originated welcome mail. */
  schoolEnabled?: boolean;
}): Promise<WhatsAppDispatchResult> {
  const to = message.toPhone.trim();
  if (!to) return { status: 'skipped', reason: 'no_recipient' };
  if (message.schoolEnabled === false) return { status: 'skipped', reason: 'disabled' };
  if (message.tenantId && message.controlPool) {
    const live = await dispatchLiveWhatsApp(
      message.controlPool,
      message.tenantId,
      to,
      message.text,
      message.purpose,
      message.schoolEnabled,
    );
    if (live.status === 'sent') return live;
    if (live.status === 'failed') return live;
  }
  if ((process.env.WHATSAPP_DISPATCH ?? 'outbox').toLowerCase() === 'disabled') {
    log.info({ purpose: message.purpose }, 'whatsapp_skipped_disabled');
    return { status: 'skipped', reason: 'disabled' };
  }
  try {
    const dir = outboxRoot();
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const path = join(dir, `${stamp}-${message.purpose.replace(/[^a-z0-9_-]/gi, '_')}.json`);
    writeFileSync(
      path,
      `${JSON.stringify(
        {
          createdAt: new Date().toISOString(),
          purpose: message.purpose,
          channel: 'whatsapp',
          to,
          text: message.text,
          note: 'OUTBOX ONLY — not WhatsApp Business API delivery evidence (OD-09 vendor OPEN)',
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
    log.info({ purpose: message.purpose, path }, 'whatsapp_outbox_written');
    return { status: 'outbox', path };
  } catch (err) {
    log.error({ err: String(err), purpose: message.purpose }, 'whatsapp_outbox_failed');
    return { status: 'failed', code: 'WHATSAPP_OUTBOX_FAILED', message: 'outbox write failed' };
  }
}
