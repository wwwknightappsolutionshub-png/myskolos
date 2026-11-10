import type { Pool } from 'pg';
import {
  TenantConnectionManager,
  type TenantRecord,
  createInAppNotification,
  getSchoolChannelActivation,
  dueLicenseReminders,
  dueVehicleServiceReminders,
  hasTransportReminderReceipt,
  listAccountsRecipients,
  listAdminRecipients,
  listDriverRecipients,
  recordTransportReminderReceipt,
} from '@myskolos/db';
import { dispatchTransactionalEmail } from './email-dispatch.js';
import { dispatchWhatsAppOutbox } from './whatsapp-dispatch.js';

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

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
}

async function notifyChannels(
  controlPool: Pool,
  tenantId: string,
  recipients: Array<{ id: string; email: string; phoneE164: string | null }>,
  title: string,
  body: string,
  purpose: string,
  client: Parameters<typeof createInAppNotification>[0],
  kind: 'vehicle_service' | 'license_expiry',
  subjectId: string,
  fireOn: string,
) {
  const channels = await getSchoolChannelActivation(client);
  const unique = new Map(recipients.map((r) => [r.id, r]));
  const list = [...unique.values()];
  if (!(await hasTransportReminderReceipt(client, kind, subjectId, fireOn, 'in_app'))) {
    for (const rec of list) {
      await createInAppNotification(client, {
        accountId: rec.id,
        kind: 'transport',
        title,
        body,
        href: '/app/facilities/transport',
        sourceType: kind,
        sourceId: subjectId,
      });
    }
    await recordTransportReminderReceipt(client, kind, subjectId, fireOn, 'in_app');
  }
  if (!(await hasTransportReminderReceipt(client, kind, subjectId, fireOn, 'email'))) {
    for (const rec of list) {
      await dispatchTransactionalEmail(controlPool, {
        to: rec.email,
        subject: title,
        text: body,
        purpose,
        tenantId,
        schoolEnabled: channels.email,
      });
    }
    await recordTransportReminderReceipt(client, kind, subjectId, fireOn, 'email');
  }
  if (!(await hasTransportReminderReceipt(client, kind, subjectId, fireOn, 'whatsapp'))) {
    for (const rec of list) {
      if (!rec.phoneE164) continue;
      await dispatchWhatsAppOutbox({
        toPhone: rec.phoneE164,
        text: `${title}\n${body}`,
        purpose,
        tenantId,
        controlPool,
        schoolEnabled: channels.whatsapp,
      });
    }
    await recordTransportReminderReceipt(client, kind, subjectId, fireOn, 'whatsapp');
  }
}

export async function sweepTransportReminders(input: {
  controlPool: Pool;
  connections: TenantConnectionManager;
}): Promise<{ tenantsSwept: number }> {
  const tenants = await listActiveTenants(input.controlPool);
  const today = todayIso();
  for (const tenant of tenants) {
    await input.connections.withTenantClient(tenant, async (client) => {
      const admins = await listAdminRecipients(client);
      const drivers = await listDriverRecipients(client);
      const accounts = await listAccountsRecipients(client);
      const vehicles = await dueVehicleServiceReminders(client, today);
      for (const v of vehicles) {
        await notifyChannels(
          input.controlPool,
          tenant.id,
          [...admins, ...drivers, ...accounts],
          `Vehicle service due soon — ${v.plateNumber}`,
          `Next service for ${v.plateNumber} is ${v.nextServiceOn} (14-day reminder).`,
          'transport_vehicle_service',
          client,
          'vehicle_service',
          v.id,
          v.nextServiceOn,
        );
      }
      const licenses = await dueLicenseReminders(client, today);
      for (const d of licenses) {
        await notifyChannels(
          input.controlPool,
          tenant.id,
          admins,
          `Driver licence expiring — ${d.fullName}`,
          `Licence for ${d.fullName} expires ${d.licenseExpiry} (30-day reminder).`,
          'transport_license_expiry',
          client,
          'license_expiry',
          d.id,
          d.licenseExpiry,
        );
      }
    });
  }
  return { tenantsSwept: tenants.length };
}
