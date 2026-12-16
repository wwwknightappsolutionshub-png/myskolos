import type { PoolClient } from 'pg';
import { newId } from './migrate.js';
import { currentAuditClientIp } from './audit-ip-context.js';

export type SecurityAuditAction =
  | 'security.login'
  | 'security.logout'
  | 'security.password_changed'
  | 'security.password_reset_completed'
  | 'security.password_reset_requested'
  | 'security.magic_link_requested'
  | 'security.magic_link_consumed'
  | 'security.finance_payment_recorded';

/** Persist school audit row (client_ip from session when middleware sets it). */
export async function recordSchoolSecurityAudit(
  client: PoolClient,
  input: {
    actorAccountId: string | null;
    action: SecurityAuditAction;
    summary: string;
    entityType?: string;
    entityId?: string | null;
  },
): Promise<void> {
  const id = newId();
  const entityId = input.entityId ?? input.actorAccountId ?? id;
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      id,
      input.actorAccountId,
      input.action,
      input.entityType ?? 'security',
      entityId,
      input.summary.slice(0, 2000),
    ],
  );
}

/** School profile email, else first active school_admin account email (for security alerts). */
export async function resolveSchoolOwnerAlertEmail(client: PoolClient): Promise<string | null> {
  const profile = await client.query<{ email: string | null }>(
    `SELECT email FROM school_profile WHERE id = 1`,
  );
  const fromProfile = profile.rows[0]?.email?.trim();
  if (fromProfile && fromProfile.includes('@')) return fromProfile.toLowerCase();

  const admin = await client.query<{ email_normalized: string }>(
    `SELECT a.email_normalized
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id AND r.role_id = 'school_admin'
     WHERE a.status = 'active'
     ORDER BY a.created_at ASC NULLS LAST
     LIMIT 1`,
  );
  const email = admin.rows[0]?.email_normalized?.trim();
  return email && email.includes('@') ? email : null;
}

export function formatSecurityAlert(input: {
  schoolHost: string;
  action: SecurityAuditAction;
  summary: string;
  actorEmail?: string | null;
}): { subject: string; text: string } {
  const ip = currentAuditClientIp();
  const subject = `MySkolOS security alert — ${input.action}`;
  const lines = [
    `School host: ${input.schoolHost}`,
    `Event: ${input.action}`,
    input.actorEmail ? `Account: ${input.actorEmail}` : null,
    ip ? `Client IP: ${ip}` : null,
    `Detail: ${input.summary}`,
    '',
    'This is an automated security notice. If you did not expect this activity, reset credentials and review the audit log.',
  ].filter(Boolean);
  return { subject, text: lines.join('\n') };
}