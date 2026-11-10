import type { Pool } from 'pg';
import {
  TenantConnectionManager,
  isMondayInLagos,
  runWeeklyParentUpdates,
  type TenantRecord,
} from '@myskolos/db';
import { createLogger } from '@myskolos/observability';
import { dispatchTransactionalEmail } from './email-dispatch.js';

const log = createLogger('weekly-updates-sweep');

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

export async function sweepWeeklyParentUpdates(input: {
  controlPool: Pool;
  connections: TenantConnectionManager;
  now?: Date;
  force?: boolean;
}): Promise<{ tenantsSwept: number; created: number }> {
  const now = input.now ?? new Date();
  if (!input.force && !isMondayInLagos(now)) {
    return { tenantsSwept: 0, created: 0 };
  }
  const tenants = await listActiveTenants(input.controlPool);
  let created = 0;
  let tenantsSwept = 0;
  for (const tenant of tenants) {
    try {
      const result = await input.connections.withTenantClient(tenant, (c) =>
        runWeeklyParentUpdates(c, null, now),
      );
      for (const mail of result.emails) {
        await dispatchTransactionalEmail(input.controlPool, {
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          purpose: 'weekly_parent_update',
        });
      }
      created += result.created;
      tenantsSwept += 1;
      log.info(
        { tenantId: tenant.id, created: result.created, weekStart: result.weekStart },
        'weekly_parent_updates_tenant_swept',
      );
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'WEEKLY_UPDATES_OFF') continue;
      log.error({ err: String(err), tenantId: tenant.id }, 'weekly_parent_updates_tenant_failed');
    }
  }
  return { tenantsSwept, created };
}
