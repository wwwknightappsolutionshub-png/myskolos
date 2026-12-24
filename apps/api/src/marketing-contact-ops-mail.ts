const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;

function pickMailbox(raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v || !EMAIL_PATTERN.test(v)) return null;
  return v.toLowerCase();
}

export type ContactMailOutcome = 'skipped' | 'smtp_sent' | 'failed';

function subjectSafeOrganisation(raw: string): string {
  return raw.replace(/[\r\n\x00-\x1f]/g, ' ').trim().slice(0, 120) || 'Inquiry';
}

/** Notify ops inbox (MAILBOX_CONNECT) when SMTP is configured. */
export async function deliverMarketingContactEmailToOps(input: {
  name: string;
  email: string;
  organisation: string;
  message: string;
}): Promise<ContactMailOutcome> {
  const host = process.env.SMTP_HOST?.trim();
  const to = pickMailbox(process.env.MAILBOX_CONNECT);
  const from = pickMailbox(process.env.MAILBOX_NOREPLY) ?? 'noreply@myskolos.com';
  if (!host || !to) return 'skipped';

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
      replyTo: input.email,
      subject: `MySkolOS marketing inquiry — ${subjectSafeOrganisation(input.organisation)}`,
      text: [
        `Name: ${input.name}`,
        `Email: ${input.email}`,
        `Organisation: ${input.organisation}`,
        '',
        input.message,
      ].join('\n'),
    });
    return 'smtp_sent';
  } catch {
    return 'failed';
  }
}