import { createLogger } from '@myskolos/observability';

const log = createLogger('security-events');

export type SecurityEventName =
  | 'auth_login_failed'
  | 'auth_rate_limited'
  | 'authz_denied'
  | 'support_grant_event'
  | 'break_glass_event';

/**
 * Minimal staging security signal — structured warn logs without secrets or emails.
 * Operators ship these to their log store; this is not a full SIEM product.
 */
export function emitSecurityEvent(
  event: SecurityEventName,
  meta: {
    code?: string;
    tenantId?: string | null;
    host?: string | null;
    grantId?: string | null;
    detail?: string;
  },
): void {
  log.warn({
    securityEvent: event,
    code: meta.code ?? null,
    tenantId: meta.tenantId ?? null,
    host: meta.host ?? null,
    grantId: meta.grantId ?? null,
    detail: meta.detail ?? null,
  });
}
