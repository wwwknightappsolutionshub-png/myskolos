import type { Pool } from 'pg';
import { dispatchMonitoringAlertEmail } from './monitoring-alert-mail.js';
import type { SecurityEventName } from './security-events.js';

const PLATFORM_SECURITY_EMAIL_EVENTS = new Set<SecurityEventName>([
  'break_glass_event',
  'support_grant_event',
]);

/**
 * High-signal platform security events → MAILBOX_ALERTS (or monitoring.alertEmail).
 * Structured logs remain authoritative; email must not block the request path.
 */
export async function notifyPlatformSecurityAlert(
  controlPool: Pool,
  event: SecurityEventName,
  meta: {
    code?: string;
    tenantId?: string | null;
    grantId?: string | null;
    detail?: string;
  },
): Promise<void> {
  if (!PLATFORM_SECURITY_EMAIL_EVENTS.has(event)) return;
  const lines = [
    `Event: ${event}`,
    meta.code ? `Code: ${meta.code}` : null,
    meta.tenantId ? `Tenant: ${meta.tenantId}` : null,
    meta.grantId ? `Grant: ${meta.grantId}` : null,
    meta.detail ? `Detail: ${meta.detail}` : null,
    `Time: ${new Date().toISOString()}`,
  ].filter(Boolean);
  try {
    await dispatchMonitoringAlertEmail(controlPool, {
      purpose: `platform_security_${event}`,
      subject: `MySkolOS platform security: ${meta.code ?? event}`,
      text: lines.join('\n'),
    });
  } catch {
    /* fail-open for request completion; logs carry the signal */
  }
}