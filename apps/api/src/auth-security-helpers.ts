import type { Request } from 'express';
import type { Pool } from 'pg';
import type { AppEnv } from '@myskolos/contracts';
import type { TenantRecord } from '@myskolos/db';
import {
  TenantConnectionManager,
  resolveAuditClientIp,
  recordSchoolSecurityAudit,
  resolveSchoolOwnerAlertEmail,
  formatSecurityAlert,
  type SecurityAuditAction,
  assertSchoolAuthIpAllowed,
  recordSchoolAuthIpAttempt,
  type AuthEndpointKey,
  assertPlatformAuthIpAllowed,
  recordPlatformAuthIpAttempt,
} from '@myskolos/db';
import { dispatchTransactionalEmail } from './email-dispatch.js';

export function requestClientIp(req: Request, env: AppEnv): string {
  const forwarded = req.headers['x-forwarded-for'];
  return (
    resolveAuditClientIp({
      remoteAddress: req.socket?.remoteAddress ?? null,
      forwardedFor: typeof forwarded === 'string' ? forwarded : null,
      trustLoopbackProxy: env.HTTPS_TRUSTED_PROXY === '1',
    }) ?? '0.0.0.0'
  );
}

export async function runSchoolAuthEndpoint<T>(
  connections: TenantConnectionManager,
  controlPool: Pool,
  tenant: TenantRecord,
  input: { clientIp: string; endpoint: AuthEndpointKey; run: () => Promise<T> },
): Promise<T> {
  return connections.withTenantClient(tenant, async (client) => {
    await assertSchoolAuthIpAllowed(client, controlPool, {
      clientIp: input.clientIp,
      endpoint: input.endpoint,
    });
    try {
      const value = await input.run();
      await recordSchoolAuthIpAttempt(client, {
        clientIp: input.clientIp,
        endpoint: input.endpoint,
        success: true,
      });
      return value;
    } catch (err) {
      await recordSchoolAuthIpAttempt(client, {
        clientIp: input.clientIp,
        endpoint: input.endpoint,
        success: false,
      });
      throw err;
    }
  });
}

export async function runPlatformAuthEndpoint<T>(
  pool: Pool,
  input: { clientIp: string; endpoint: string; run: () => Promise<T> },
): Promise<T> {
  await assertPlatformAuthIpAllowed(pool, { clientIp: input.clientIp, endpoint: input.endpoint });
  try {
    const value = await input.run();
    await recordPlatformAuthIpAttempt(pool, {
      clientIp: input.clientIp,
      endpoint: input.endpoint,
      success: true,
    });
    return value;
  } catch (err) {
    await recordPlatformAuthIpAttempt(pool, {
      clientIp: input.clientIp,
      endpoint: input.endpoint,
      success: false,
    });
    throw err;
  }
}

export async function auditAndAlertSchoolSecurity(input: {
  controlPool: Pool;
  connections: TenantConnectionManager;
  tenant: TenantRecord;
  action: SecurityAuditAction;
  summary: string;
  actorAccountId: string | null;
  actorEmail?: string | null;
}): Promise<void> {
  await input.connections.withTenantClient(input.tenant, async (client) => {
    await recordSchoolSecurityAudit(client, {
      actorAccountId: input.actorAccountId,
      action: input.action,
      summary: input.summary,
    });
    const ownerEmail = await resolveSchoolOwnerAlertEmail(client);
    if (!ownerEmail) return;
    const mail = formatSecurityAlert({
      schoolHost: input.tenant.primaryHost,
      action: input.action,
      summary: input.summary,
      actorEmail: input.actorEmail ?? null,
    });
    try {
      await dispatchTransactionalEmail(input.controlPool, {
        to: ownerEmail,
        subject: mail.subject,
        text: mail.text,
        purpose: 'security_alert',
        schoolEnabled: true,
        tenantId: input.tenant.id,
      });
    } catch {
      /* audit row is authoritative; email must not block auth flows */
    }
  });
}