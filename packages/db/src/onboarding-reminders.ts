import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { createInAppNotification } from './messaging.js';
import { getSetupChecklist, isSetupComplete } from './school-setup.js';

export type OnboardingReminderMilestone = 'day3' | 'day7';
export type OnboardingReminderChannel = 'email' | 'whatsapp' | 'in_app';

export type OnboardingAdminRecipient = {
  accountId: string;
  email: string;
  displayName: string;
  phoneE164: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Day-3 once age ≥ 3d; day-7 once age ≥ 7d (catch-up friendly). */
export function dueOnboardingMilestones(
  firstLoginAt: Date,
  now: Date = new Date(),
): OnboardingReminderMilestone[] {
  const days = Math.floor((now.getTime() - firstLoginAt.getTime()) / DAY_MS);
  const due: OnboardingReminderMilestone[] = [];
  if (days >= 3) due.push('day3');
  if (days >= 7) due.push('day7');
  return due;
}

export function onboardingReminderCopy(
  milestone: OnboardingReminderMilestone,
  incompleteTitles: string[],
): { title: string; body: string; emailSubject: string } {
  const stages =
    incompleteTitles.length > 0 ? incompleteTitles.join(', ') : 'required school setup stages';
  if (milestone === 'day3') {
    return {
      title: 'Finish school setup (3-day reminder)',
      body: `Your school still needs: ${stages}. Open Setup to complete required stages before day-to-day work is ready.`,
      emailSubject: 'MySkolOS reminder: finish school setup (day 3)',
    };
  }
  return {
    title: 'Finish school setup (7-day reminder)',
    body: `Required setup is still incomplete (${stages}). Please complete profile, campuses and academic year in Setup.`,
    emailSubject: 'MySkolOS reminder: school setup still incomplete (day 7)',
  };
}

export async function getOnboardingReminderClock(
  client: PoolClient,
): Promise<Date | null> {
  const row = await client.query<{ first_login_at: Date | null }>(
    `SELECT min(a.first_login_at) AS first_login_at
     FROM school_accounts a
     JOIN account_roles ar ON ar.account_id = a.id AND ar.role_id = 'school_admin'
     WHERE a.status = 'active' AND a.first_login_at IS NOT NULL`,
  );
  const value = row.rows[0]?.first_login_at;
  return value ? new Date(value) : null;
}

export async function listSchoolAdminReminderRecipients(
  client: PoolClient,
): Promise<OnboardingAdminRecipient[]> {
  const rows = await client.query<{
    id: string;
    email_normalized: string;
    display_name: string;
    phone_e164: string | null;
  }>(
    `SELECT a.id, a.email_normalized, a.display_name, a.phone_e164
     FROM school_accounts a
     JOIN account_roles ar ON ar.account_id = a.id AND ar.role_id = 'school_admin'
     WHERE a.status = 'active'`,
  );
  return rows.rows.map((r) => ({
    accountId: String(r.id),
    email: String(r.email_normalized),
    displayName: String(r.display_name),
    phoneE164: r.phone_e164 == null ? null : String(r.phone_e164),
  }));
}

export async function hasReminderReceipt(
  client: PoolClient,
  milestone: OnboardingReminderMilestone,
  channel: OnboardingReminderChannel,
): Promise<boolean> {
  const key = `${milestone}:${channel}`;
  const row = await client.query(
    `SELECT 1 FROM onboarding_reminder_dispatches WHERE receipt_key = $1 LIMIT 1`,
    [key],
  );
  return Boolean(row.rowCount);
}

export async function recordReminderReceipt(
  client: PoolClient,
  input: {
    milestone: OnboardingReminderMilestone;
    channel: OnboardingReminderChannel;
    recipientAccountId?: string | null;
  },
): Promise<'inserted' | 'duplicate'> {
  const receiptKey = `${input.milestone}:${input.channel}`;
  try {
    await client.query(
      `INSERT INTO onboarding_reminder_dispatches
         (id, milestone, channel, recipient_account_id, receipt_key)
       VALUES ($1,$2,$3,$4,$5)`,
      [
        newId(),
        input.milestone,
        input.channel,
        input.recipientAccountId ?? null,
        receiptKey,
      ],
    );
    return 'inserted';
  } catch {
    return 'duplicate';
  }
}

export type TenantOnboardingReminderPlan = {
  setupComplete: boolean;
  firstLoginAt: Date | null;
  dueMilestones: OnboardingReminderMilestone[];
  incompleteRequiredTitles: string[];
  recipients: OnboardingAdminRecipient[];
};

export async function planTenantOnboardingReminders(
  client: PoolClient,
  now: Date = new Date(),
): Promise<TenantOnboardingReminderPlan> {
  const checklist = await getSetupChecklist(client);
  const setupComplete = isSetupComplete(checklist);
  const incompleteRequiredTitles = checklist
    .filter((c) => c.requiredForPilot && c.status !== 'complete')
    .map((c) => c.title);
  const firstLoginAt = await getOnboardingReminderClock(client);
  const recipients = await listSchoolAdminReminderRecipients(client);
  if (setupComplete || !firstLoginAt) {
    return {
      setupComplete,
      firstLoginAt,
      dueMilestones: [],
      incompleteRequiredTitles,
      recipients,
    };
  }
  const candidates = dueOnboardingMilestones(firstLoginAt, now);
  const dueMilestones: OnboardingReminderMilestone[] = [];
  for (const milestone of candidates) {
    // A milestone is due if any channel still missing — orchestrator checks per channel.
    const emailDone = await hasReminderReceipt(client, milestone, 'email');
    const waDone = await hasReminderReceipt(client, milestone, 'whatsapp');
    const inAppDone = await hasReminderReceipt(client, milestone, 'in_app');
    if (!emailDone || !waDone || !inAppDone) {
      dueMilestones.push(milestone);
    }
  }
  return {
    setupComplete,
    firstLoginAt,
    dueMilestones,
    incompleteRequiredTitles,
    recipients,
  };
}

export async function dispatchInAppOnboardingReminders(
  client: PoolClient,
  input: {
    milestone: OnboardingReminderMilestone;
    incompleteTitles: string[];
    recipients: OnboardingAdminRecipient[];
  },
): Promise<{ status: 'sent' | 'skipped' | 'duplicate'; count: number }> {
  if (await hasReminderReceipt(client, input.milestone, 'in_app')) {
    return { status: 'duplicate', count: 0 };
  }
  if (input.recipients.length === 0) {
    await recordReminderReceipt(client, {
      milestone: input.milestone,
      channel: 'in_app',
    });
    return { status: 'skipped', count: 0 };
  }
  const copy = onboardingReminderCopy(input.milestone, input.incompleteTitles);
  let count = 0;
  for (const recipient of input.recipients) {
    await createInAppNotification(client, {
      accountId: recipient.accountId,
      kind: 'system',
      title: copy.title,
      body: copy.body,
      href: '/app/setup',
      sourceType: 'onboarding_reminder',
      sourceId: input.milestone,
    });
    count += 1;
  }
  const recorded = await recordReminderReceipt(client, {
    milestone: input.milestone,
    channel: 'in_app',
    recipientAccountId: input.recipients[0]?.accountId ?? null,
  });
  if (recorded === 'duplicate') return { status: 'duplicate', count: 0 };
  return { status: 'sent', count };
}

export async function assertReminderTableReady(client: PoolClient): Promise<void> {
  const row = await client.query(
    `SELECT to_regclass('public.onboarding_reminder_dispatches') IS NOT NULL AS ok`,
  );
  if (!row.rows[0]?.ok) {
    throw new TenantAccessError(
      'ONBOARDING_REMINDER_SCHEMA',
      'onboarding reminder migration not applied',
    );
  }
}
