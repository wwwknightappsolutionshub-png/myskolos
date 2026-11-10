/**
 * DEC-INT communication availability (owner 2026-11-08, ADR-020).
 * Effective use is global platform availability AND per-school platform availability AND the school's own switch.
 * A named vendor is not approved. Lab outbox may capture a message; that is not "connected and active".
 */
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { getPlatformEmailSettings } from './platform-email.js';
import { getPlatformMessagingSettings } from './platform-messaging-settings.js';

type ControlClient = Pool | PoolClient;

export const CHANNEL_UI_STATUSES = [
  'platform_unavailable',
  'disabled_by_platform_for_school',
  'disabled_by_school',
  'awaiting_configuration',
  'pending_provider_verification',
  'connected_active',
  'provider_error',
] as const;

export type ChannelUiStatus = (typeof CHANNEL_UI_STATUSES)[number];

export const CHANNEL_STATUS_LABEL: Record<ChannelUiStatus, string> = {
  platform_unavailable: 'Platform unavailable',
  disabled_by_platform_for_school: 'Disabled by platform owner for this school',
  disabled_by_school: 'Disabled by school',
  awaiting_configuration: 'Awaiting configuration',
  pending_provider_verification: 'Pending provider verification',
  connected_active: 'Connected and active',
  provider_error: 'Provider error or suspended',
};

export type NumberVerification = 'not_required' | 'missing' | 'pending' | 'verified' | 'rejected';

export type ChannelAvailabilityInput = {
  globalEnabled: boolean;
  platformAllowsSchool: boolean;
  schoolEnabled: boolean;
  /** True only after the owner names and approves a vendor. Never inferred. */
  providerApproved: boolean;
  providerConfigured: boolean;
  /** Lab file/outbox adapter. Allows a local capture without claiming a live vendor. */
  labAdapter: boolean;
  providerError?: boolean;
  numberVerification?: NumberVerification;
};

/** No vendor has been named. Do not flip these without an owner record in docs/17. */
export const NAMED_PROVIDER_APPROVED = {
  email: false,
  sms: false,
  whatsapp: false,
  webPush: false,
} as const;

export function channelGatesOpen(
  input: Pick<ChannelAvailabilityInput, 'globalEnabled' | 'platformAllowsSchool' | 'schoolEnabled'>,
): boolean {
  return input.globalEnabled && input.platformAllowsSchool && input.schoolEnabled;
}

export function channelUiStatus(input: ChannelAvailabilityInput): ChannelUiStatus {
  if (!input.globalEnabled) return 'platform_unavailable';
  if (!input.platformAllowsSchool) return 'disabled_by_platform_for_school';
  if (!input.schoolEnabled) return 'disabled_by_school';
  if (input.providerError) return 'provider_error';
  const verification = input.numberVerification ?? 'not_required';
  if (verification === 'pending' || verification === 'rejected') return 'pending_provider_verification';
  if (verification === 'missing') return 'awaiting_configuration';
  if (!input.providerApproved || !input.providerConfigured) return 'awaiting_configuration';
  return 'connected_active';
}

export function channelDeliveryPermitted(input: ChannelAvailabilityInput): boolean {
  if (!channelGatesOpen(input) || input.providerError) return false;
  const verification = input.numberVerification ?? 'not_required';
  if (verification === 'pending' || verification === 'rejected' || verification === 'missing') return false;
  if (!input.providerConfigured) return false;
  return input.providerApproved || input.labAdapter;
}

export function normalizeWhatsAppE164(raw: string): string | null {
  const compact = raw.replace(/[\s()-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(compact)) return null;
  return compact;
}

export function maskE164(e164: string): string {
  if (e164.length <= 6) return '••••';
  return `${e164.slice(0, 4)}••••${e164.slice(-4)}`;
}

export type SchoolChannelSwitches = {
  email: boolean;
  sms: boolean;
  whatsapp: boolean;
  webPush: boolean;
};

export type ChannelStatusView = {
  channel: 'email' | 'sms' | 'whatsapp' | 'web_push';
  status: ChannelUiStatus;
  statusLabel: string;
  globalEnabled: boolean;
  platformAllowsSchool: boolean;
  schoolEnabled: boolean;
  deliveryPermitted: boolean;
  providerApproved: boolean;
  whatsappNumberMasked: string | null;
};

function present(
  channel: ChannelStatusView['channel'],
  input: ChannelAvailabilityInput,
  whatsappNumberMasked: string | null,
): ChannelStatusView {
  const status = channelUiStatus(input);
  return {
    channel,
    status,
    statusLabel: CHANNEL_STATUS_LABEL[status],
    globalEnabled: input.globalEnabled,
    platformAllowsSchool: input.platformAllowsSchool,
    schoolEnabled: input.schoolEnabled,
    deliveryPermitted: channelDeliveryPermitted(input),
    providerApproved: input.providerApproved,
    whatsappNumberMasked,
  };
}

export async function describeTenantChannels(
  control: ControlClient,
  tenantId: string,
  school: SchoolChannelSwitches,
): Promise<{ channels: ChannelStatusView[] }> {
  const email = await getPlatformEmailSettings(control);
  const messaging = await getPlatformMessagingSettings(control);
  const tenant = await control.query(
    `SELECT sms_enabled, whatsapp_enabled, platform_email_allowed, platform_web_push_allowed,
            whatsapp_e164, whatsapp_verification
     FROM tenants WHERE id = $1`,
    [tenantId],
  );
  const row = tenant.rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    throw new TenantAccessError('TENANT_NOT_FOUND', 'School not found');
  }
  const emailConfigured = email.mode === 'outbox' || (email.mode === 'smtp' && Boolean(email.fromAddress && email.smtpHost));
  const smsConfigured =
    messaging.smsAdapter === 'outbox' ||
    (messaging.smsAdapter === 'twilio' && messaging.smsAuthSecretConfigured && Boolean(messaging.smsSenderId)) ||
    (messaging.smsAdapter === 'custom_http' &&
      messaging.smsCustomUrl != null &&
      messaging.smsCustomSecretConfigured);
  const waConfigured = messaging.waCustomUrl != null && messaging.waCustomSecretConfigured;
  const pushConfigured =
    messaging.pushAdapter === 'outbox' ||
    (messaging.pushAdapter === 'web_push' &&
      Boolean(messaging.vapidPublicKey) &&
      messaging.vapidPrivateConfigured);
  const e164 = row.whatsapp_e164 == null ? null : String(row.whatsapp_e164);
  const verificationRaw = String(row.whatsapp_verification ?? 'none');
  const numberVerification: NumberVerification = !e164
    ? 'missing'
    : verificationRaw === 'pending' || verificationRaw === 'verified' || verificationRaw === 'rejected'
      ? verificationRaw
      : 'pending';

  return {
    channels: [
      present('email', {
        globalEnabled: email.mode !== 'disabled',
        platformAllowsSchool: Boolean(row.platform_email_allowed),
        schoolEnabled: school.email,
        providerApproved: NAMED_PROVIDER_APPROVED.email,
        providerConfigured: emailConfigured,
        labAdapter: email.mode === 'outbox',
      }, null),
      present('sms', {
        globalEnabled: messaging.smsPlatformEnabled,
        platformAllowsSchool: Boolean(row.sms_enabled),
        schoolEnabled: school.sms,
        providerApproved: NAMED_PROVIDER_APPROVED.sms,
        providerConfigured: smsConfigured,
        labAdapter: messaging.smsAdapter === 'outbox',
      }, null),
      present('whatsapp', {
        globalEnabled: messaging.waPlatformEnabled,
        platformAllowsSchool: Boolean(row.whatsapp_enabled),
        schoolEnabled: school.whatsapp,
        providerApproved: NAMED_PROVIDER_APPROVED.whatsapp,
        providerConfigured: waConfigured,
        labAdapter: false,
        numberVerification,
      }, e164 ? maskE164(e164) : null),
      present('web_push', {
        globalEnabled: messaging.pushPlatformEnabled,
        platformAllowsSchool: Boolean(row.platform_web_push_allowed),
        schoolEnabled: school.webPush,
        providerApproved: NAMED_PROVIDER_APPROVED.webPush,
        providerConfigured: pushConfigured,
        labAdapter: messaging.pushAdapter === 'outbox',
      }, null),
    ],
  };
}

export async function setTenantWhatsAppNumber(
  control: ControlClient,
  tenantId: string,
  raw: string | null,
): Promise<{ masked: string | null; verification: 'none' | 'pending' }> {
  const trimmed = raw?.trim() ?? '';
  const e164 = trimmed.length === 0 ? null : normalizeWhatsAppE164(trimmed);
  if (trimmed.length > 0 && !e164) {
    throw new TenantAccessError(
      'WHATSAPP_NUMBER_INVALID',
      'Enter the school WhatsApp number in international form, starting with +',
    );
  }
  if (e164) {
    const clash = await control.query(
      `SELECT id FROM tenants WHERE whatsapp_e164 = $1 AND id <> $2`,
      [e164, tenantId],
    );
    if (clash.rows[0]) {
      throw new TenantAccessError(
        'WHATSAPP_NUMBER_IN_USE',
        'That WhatsApp number is already registered to another school',
      );
    }
  }
  try {
    const updated = await control.query(
      `UPDATE tenants
       SET whatsapp_e164 = $2::text,
           whatsapp_verification = CASE WHEN $2::text IS NULL THEN 'none' ELSE 'pending' END,
           updated_at = now()
       WHERE id = $1
       RETURNING whatsapp_e164, whatsapp_verification`,
      [tenantId, e164],
    );
    if (!updated.rows[0]) throw new TenantAccessError('TENANT_NOT_FOUND', 'School not found');
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      throw new TenantAccessError(
        'WHATSAPP_NUMBER_IN_USE',
        'That WhatsApp number is already registered to another school',
      );
    }
    throw err;
  }
  return {
    masked: e164 ? maskE164(e164) : null,
    verification: e164 ? 'pending' : 'none',
  };
}
