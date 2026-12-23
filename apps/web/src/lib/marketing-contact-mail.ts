import {
  marketingContactMailbox,
  smtpPasswordSecretRefFromProcess,
  systemFromMailbox,
} from '@myskolos/contracts';
import type { ContactInput } from './marketing-contact';

export type ContactMailOutcome = 'skipped' | 'smtp_sent' | 'failed';

/**
 * Delivers a marketing inquiry to MAILBOX_CONNECT when SMTP_* is configured in `.env`.
 * Fails closed (skipped) when host, password, or connect mailbox is missing.
 */
export async function deliverMarketingContactEmail(
  value: ContactInput,
): Promise<ContactMailOutcome> {
  const host = process.env.SMTP_HOST?.trim();
  const to = marketingContactMailbox();
  const from = systemFromMailbox();
  if (!host || !to) return 'skipped';
  if (!smtpPasswordSecretRefFromProcess()) return 'skipped';

  const password = process.env.SMTP_PASSWORD?.trim();
  if (!password) return 'skipped';

  const port = Number(process.env.SMTP_PORT ?? 587);
  const secure = process.env.SMTP_SECURE === '1' || port === 465;
  const user = process.env.SMTP_USER?.trim() || undefined;

  try {
    const nodemailer = await import('nodemailer');
    const transport = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user ? { user, pass: password } : undefined,
    });
    await transport.sendMail({
      from,
      to,
      replyTo: value.email,
      subject: `MySkolOS marketing inquiry — ${value.organisation}`,
      text: [
        `Name: ${value.name}`,
        `Email: ${value.email}`,
        `Organisation: ${value.organisation}`,
        '',
        value.message,
      ].join('\n'),
    });
    return 'smtp_sent';
  } catch {
    return 'failed';
  }
}