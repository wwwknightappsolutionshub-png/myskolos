/**
 * One-shot "Successful Onboarded" email when required setup first becomes complete.
 */
import type { Pool } from 'pg';
import type { PoolClient } from 'pg';
import {
  hasTemplateSendReceipt,
  isSetupComplete,
  getSetupChecklist,
  listSchoolAdminReminderRecipients,
  getSchoolProfile,
  recordTemplateSendReceipt,
  type TenantRecord,
} from '@myskolos/db';
import { tenantSupportMailto } from '@myskolos/contracts';
import { createLogger } from '@myskolos/observability';
import { dispatchTransactionalEmail, renderSystemEmailTemplate, schoolAppBase } from './email-dispatch.js';

const log = createLogger('setup-complete-notify');

export async function maybeNotifySuccessfulOnboarded(input: {
  controlPool: Pool;
  tenant: TenantRecord;
  client: PoolClient;
  wasCompleteBefore: boolean;
}): Promise<{ sent: boolean; reason?: string }> {
  if (input.wasCompleteBefore) return { sent: false, reason: 'already_complete' };

  const checklist = await getSetupChecklist(input.client);
  if (!isSetupComplete(checklist)) return { sent: false, reason: 'still_incomplete' };

  const receiptKey = `successful_onboarded:${input.tenant.id}`;
  if (await hasTemplateSendReceipt(input.controlPool, receiptKey)) {
    return { sent: false, reason: 'duplicate' };
  }

  const recipients = await listSchoolAdminReminderRecipients(input.client);
  if (recipients.length === 0) return { sent: false, reason: 'no_recipients' };

  const profile = await getSchoolProfile(input.client);
  const schoolName = profile?.displayName ?? input.tenant.displayName;
  const homeUrl = `${schoolAppBase(input.tenant.primaryHost)}/app`;

  let anyOk = false;
  for (const recipient of recipients) {
    const rendered = await renderSystemEmailTemplate(
      input.controlPool,
      'successful_onboarded',
      {
        schoolName,
        ownerName: recipient.displayName,
        homeUrl,
        setupUrl: `${homeUrl}/setup`,
        supportUrl: tenantSupportMailto(),
      },
    );
    if (!rendered) continue;
    const result = await dispatchTransactionalEmail(input.controlPool, {
      to: recipient.email,
      subject: rendered.subject,
      text: rendered.text,
      ...(rendered.html ? { html: rendered.html } : {}),
      purpose: 'successful_onboarded',
    });
    if (result.status === 'outbox' || result.status === 'smtp_sent') anyOk = true;
  }

  if (anyOk) {
    await recordTemplateSendReceipt(input.controlPool, {
      systemKey: 'successful_onboarded',
      tenantId: input.tenant.id,
      recipientEmail: recipients[0]!.email,
      purpose: 'successful_onboarded',
      receiptKey,
    });
    log.info({ tenantId: input.tenant.id }, 'successful_onboarded_sent');
    return { sent: true };
  }
  return { sent: false, reason: 'dispatch_failed' };
}
