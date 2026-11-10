import type { Pool } from 'pg';
import {
  TenantConnectionManager,
  enqueuePushOutbox,
  getSchoolChannelActivation,
  listDueChannelOutbox,
  markChannelOutbox,
  releaseDueInAppNotifications,
  type TenantRecord,
} from '@myskolos/db';
import { createLogger } from '@myskolos/observability';
import { dispatchTransactionalEmail } from './email-dispatch.js';

const log = createLogger('quiet-hours-sweep');

async function listActiveTenants(controlPool: Pool): Promise<TenantRecord[]> {
  const rows = await controlPool.query(
    `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
     FROM tenants WHERE lifecycle_state = 'ACTIVE' ORDER BY slug`,
  );
  return rows.rows.map((row) => ({
    id: String(row.id),
    slug: String(row.slug),
    displayName: String(row.display_name),
    lifecycleState: String(row.lifecycle_state) as TenantRecord['lifecycleState'],
    primaryHost: String(row.primary_host),
    dbName: String(row.db_name),
    dbRole: String(row.db_role),
    secretRef: String(row.secret_ref),
    schemaVersion: row.schema_version == null ? null : String(row.schema_version),
  }));
}

export async function releaseQuietHoursForTenant(input: {
  tenant: TenantRecord;
  connections: TenantConnectionManager;
  controlPool: Pool;
  now?: Date | undefined;
}): Promise<{ inAppReleased: number; emailsReleased: number; emailsFailed: number }> {
  const now = input.now ?? new Date();
  const released = await input.connections.withTenantClient(input.tenant, (c) =>
    releaseDueInAppNotifications(c, now),
  );
  for (const row of released) {
    await input.connections.withTenantClient(input.tenant, (c) =>
      enqueuePushOutbox(c, { accountId: row.accountId, kind: row.kind }),
    );
  }
  const schoolChannels = await input.connections.withTenantClient(input.tenant, (c) =>
    getSchoolChannelActivation(c),
  );
  const due = await input.connections.withTenantClient(input.tenant, (c) =>
    listDueChannelOutbox(c, now),
  );
  let emailsReleased = 0;
  let emailsFailed = 0;
  for (const item of due) {
    if (item.channel !== 'email') {
      await input.connections.withTenantClient(input.tenant, (c) =>
        markChannelOutbox(c, item.id, 'skipped', 'sms quiet-hours release is lab-deferred'),
      );
      continue;
    }
    const result = await dispatchTransactionalEmail(input.controlPool, {
      to: item.address,
      subject: item.subject ?? 'School notice',
      text: item.body,
      purpose: item.purpose,
      tenantId: input.tenant.id,
      schoolEnabled: schoolChannels.email,
    });
    if (result.status === 'failed') {
      emailsFailed += 1;
      await input.connections.withTenantClient(input.tenant, (c) =>
        markChannelOutbox(c, item.id, 'failed', result.message),
      );
    } else {
      emailsReleased += 1;
      await input.connections.withTenantClient(input.tenant, (c) =>
        markChannelOutbox(c, item.id, result.status === 'skipped' ? 'skipped' : 'released'),
      );
    }
  }
  return { inAppReleased: released.length, emailsReleased, emailsFailed };
}

export async function sweepQuietHoursReleases(input: {
  controlPool: Pool;
  connections: TenantConnectionManager;
  now?: Date | undefined;
}): Promise<{ tenantsSwept: number; inAppReleased: number; emailsReleased: number }> {
  const tenants = await listActiveTenants(input.controlPool);
  let tenantsSwept = 0;
  let inAppReleased = 0;
  let emailsReleased = 0;
  for (const tenant of tenants) {
    try {
      const result = await releaseQuietHoursForTenant({
        tenant,
        connections: input.connections,
        controlPool: input.controlPool,
        ...(input.now ? { now: input.now } : {}),
      });
      tenantsSwept += 1;
      inAppReleased += result.inAppReleased;
      emailsReleased += result.emailsReleased;
    } catch (err) {
      log.error({ err: String(err), tenantId: tenant.id }, 'quiet_hours_tenant_release_failed');
    }
  }
  return { tenantsSwept, inAppReleased, emailsReleased };
}
