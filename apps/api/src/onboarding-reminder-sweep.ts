/**
 * Target A onboarding reminder sweep (day 3 / day 7 after first login).
 * Email + WhatsApp use lab outbox/smtp settings — not live delivery proof (OD-09).
 */
import type { Pool } from 'pg';
import {
  TenantConnectionManager,
  dispatchInAppOnboardingReminders,
  hasReminderReceipt,
  onboardingReminderCopy,
  getSchoolChannelActivation,
  planTenantOnboardingReminders,
  recordReminderReceipt,
  type OnboardingReminderMilestone,
  type TenantRecord,
} from '@myskolos/db';
import { tenantSupportMailto } from '@myskolos/contracts';
import { createLogger } from '@myskolos/observability';
import { dispatchTransactionalEmail, renderSystemEmailTemplate, schoolAppBase } from './email-dispatch.js';
import { dispatchWhatsAppOutbox } from './whatsapp-dispatch.js';

const log = createLogger('onboarding-reminder-sweep');

export type SweepTenantResult = {
  tenantId: string;
  slug: string;
  setupComplete: boolean;
  milestones: OnboardingReminderMilestone[];
  channels: Record<string, string>;
};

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

async function dispatchEmailForMilestone(
  controlPool: Pool,
  tenantId: string,
  milestone: OnboardingReminderMilestone,
  plan: Awaited<ReturnType<typeof planTenantOnboardingReminders>>,
  schoolHost: string,
  schoolEnabled: boolean,
): Promise<string> {
  const copy = onboardingReminderCopy(milestone, plan.incompleteRequiredTitles);
  const emails = plan.recipients.map((r) => r.email).filter(Boolean);
  if (emails.length === 0) return 'skipped_no_recipient';
  const setupUrl = `${schoolAppBase(schoolHost)}/app/setup`;
  const stages = plan.incompleteRequiredTitles.join(', ') || 'required stages';

  let anyOk = false;
  let disabled = false;
  for (const to of emails) {
    const recipientName =
      plan.recipients.find((r) => r.email === to)?.displayName ?? 'School admin';
    const personalized = await renderSystemEmailTemplate(controlPool, 'incomplete_onboarding', {
      schoolName: schoolHost,
      ownerName: recipientName,
      incompleteStages: stages,
      setupUrl,
      supportUrl: tenantSupportMailto(),
    });
    const result = await dispatchTransactionalEmail(controlPool, {
      to,
      subject: personalized?.subject ?? copy.emailSubject,
      text: personalized?.text ?? `${copy.body}\n\nOpen Setup: ${setupUrl}\n`,
      ...(personalized?.html ? { html: personalized.html } : {}),
      purpose: `onboarding_reminder_${milestone}`,
      tenantId,
      schoolEnabled,
    });
    if (result.status === 'outbox' || result.status === 'smtp_sent') anyOk = true;
    if (result.status === 'skipped' && result.reason === 'disabled') disabled = true;
  }
  if (disabled && !anyOk) return 'skipped_disabled';
  return anyOk ? 'sent' : 'failed';
}

async function dispatchWhatsAppForMilestone(
  controlPool: Pool,
  tenantId: string,
  milestone: OnboardingReminderMilestone,
  plan: Awaited<ReturnType<typeof planTenantOnboardingReminders>>,
  schoolHost: string,
  schoolEnabled: boolean,
): Promise<string> {
  const copy = onboardingReminderCopy(milestone, plan.incompleteRequiredTitles);
  const phones = plan.recipients.map((r) => r.phoneE164).filter((p): p is string => Boolean(p));
  if (phones.length === 0) return 'skipped_no_phone';

  let anyOk = false;
  let disabled = false;
  for (const toPhone of phones) {
    const result = await dispatchWhatsAppOutbox({
      toPhone,
      text: `${copy.title}\n${copy.body}\nSetup: https://${schoolHost}/app/setup`,
      purpose: `onboarding_reminder_${milestone}`,
      tenantId,
      controlPool,
      schoolEnabled,
    });
    if (result.status === 'outbox' || result.status === 'sent') anyOk = true;
    if (result.status === 'skipped') disabled = true;
  }
  if (disabled && !anyOk) return 'skipped_disabled';
  return anyOk ? 'sent' : 'failed';
}

export async function sweepTenantOnboardingReminders(input: {
  controlPool: Pool;
  connections: TenantConnectionManager;
  tenant: TenantRecord;
  now?: Date;
}): Promise<SweepTenantResult> {
  const { controlPool, connections, tenant } = input;
  const now = input.now ?? new Date();
  const channels: Record<string, string> = {};

  const plan = await connections.withTenantClient(tenant, (client) =>
    planTenantOnboardingReminders(client, now),
  );

  if (plan.setupComplete || plan.dueMilestones.length === 0) {
    return {
      tenantId: tenant.id,
      slug: tenant.slug,
      setupComplete: plan.setupComplete,
      milestones: [],
      channels,
    };
  }

  for (const milestone of plan.dueMilestones) {
    await connections.withTenantClient(tenant, async (client) => {
      if (!(await hasReminderReceipt(client, milestone, 'in_app'))) {
        const inApp = await dispatchInAppOnboardingReminders(client, {
          milestone,
          incompleteTitles: plan.incompleteRequiredTitles,
          recipients: plan.recipients,
        });
        channels[`${milestone}:in_app`] = inApp.status;
      } else {
        channels[`${milestone}:in_app`] = 'duplicate';
      }

      const schoolChannels = await getSchoolChannelActivation(client);
      if (!(await hasReminderReceipt(client, milestone, 'email'))) {
        const emailStatus = await dispatchEmailForMilestone(
          controlPool,
          tenant.id,
          milestone,
          plan,
          tenant.primaryHost,
          schoolChannels.email,
        );
        if (emailStatus === 'sent' || emailStatus.startsWith('skipped')) {
          await recordReminderReceipt(client, {
            milestone,
            channel: 'email',
            recipientAccountId: plan.recipients[0]?.accountId ?? null,
          });
        }
        channels[`${milestone}:email`] = emailStatus;
      } else {
        channels[`${milestone}:email`] = 'duplicate';
      }

      if (!(await hasReminderReceipt(client, milestone, 'whatsapp'))) {
        const waStatus = await dispatchWhatsAppForMilestone(
          controlPool,
          tenant.id,
          milestone,
          plan,
          tenant.primaryHost,
          schoolChannels.whatsapp,
        );
        if (waStatus === 'sent' || waStatus.startsWith('skipped')) {
          await recordReminderReceipt(client, {
            milestone,
            channel: 'whatsapp',
            recipientAccountId: plan.recipients[0]?.accountId ?? null,
          });
        }
        channels[`${milestone}:whatsapp`] = waStatus;
      } else {
        channels[`${milestone}:whatsapp`] = 'duplicate';
      }
    });
  }

  log.info(
    { tenantId: tenant.id, slug: tenant.slug, channels },
    'onboarding_reminder_tenant_swept',
  );

  return {
    tenantId: tenant.id,
    slug: tenant.slug,
    setupComplete: false,
    milestones: plan.dueMilestones,
    channels,
  };
}

export async function sweepAllActiveOnboardingReminders(input: {
  controlPool: Pool;
  connections: TenantConnectionManager;
  now?: Date;
}): Promise<{ tenantsSwept: number; results: SweepTenantResult[] }> {
  const tenants = await listActiveTenants(input.controlPool);
  const results: SweepTenantResult[] = [];
  for (const tenant of tenants) {
    try {
      results.push(
        await sweepTenantOnboardingReminders({
          controlPool: input.controlPool,
          connections: input.connections,
          tenant,
          ...(input.now ? { now: input.now } : {}),
        }),
      );
    } catch (err) {
      log.error(
        { tenantId: tenant.id, err: String(err) },
        'onboarding_reminder_tenant_failed',
      );
      results.push({
        tenantId: tenant.id,
        slug: tenant.slug,
        setupComplete: false,
        milestones: [],
        channels: { error: err instanceof Error ? err.message : String(err) },
      });
    }
  }
  return { tenantsSwept: results.length, results };
}
