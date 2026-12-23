import { NextResponse } from 'next/server';
import {
  appendLocalContactInquiry,
  consumeContactRateLimit,
  hashContactIp,
  isMarketingContactOriginAllowed,
  validateContactInput,
} from '../../../../lib/marketing-contact';
import { deliverMarketingContactEmail } from '../../../../lib/marketing-contact-mail';
import { resolveTrustedClientIp } from '../../../../lib/trusted-client-ip';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!isMarketingContactOriginAllowed(request)) {
    return NextResponse.json(
      { ok: false, code: 'ORIGIN_REJECTED', message: 'Forbidden' },
      { status: 403 },
    );
  }

  const trustProxy = process.env.HTTPS_TRUSTED_PROXY === '1';
  const ip = resolveTrustedClientIp({
    remoteAddress: trustProxy ? '127.0.0.1' : null,
    forwardedFor: request.headers.get('x-forwarded-for'),
    trustLoopbackProxy: trustProxy,
  });
  const rateKey = hashContactIp(ip);
  if (!consumeContactRateLimit(rateKey)) {
    return NextResponse.json(
      {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Too many inquiries from this network. Try again later.',
      },
      { status: 429 },
    );
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INVALID_JSON', message: 'Request body must be JSON.', fieldErrors: {} },
      { status: 400 },
    );
  }

  const validated = validateContactInput(raw);
  if (!validated.ok) {
    return NextResponse.json(
      {
        ok: false,
        code: 'VALIDATION',
        message: 'Please correct the highlighted fields.',
        fieldErrors: validated.fieldErrors,
      },
      { status: 400 },
    );
  }

  const outcome = await appendLocalContactInquiry(validated.value, { ipHash: rateKey });
  const mailOutcome = await deliverMarketingContactEmail(validated.value);
  if (outcome === 'DISABLED') {
    return NextResponse.json(
      {
        ok: false,
        code: 'CONTACT_DELIVERY_UNAVAILABLE',
        message:
          'Contact inquiry storage is disabled in this environment. Use school onboarding for local evaluation, or ask the operator to enable the local inquiry inbox.',
      },
      { status: 503 },
    );
  }

  const code =
    mailOutcome === 'smtp_sent'
      ? 'ACCEPTED_AND_EMAILED'
      : mailOutcome === 'failed'
        ? 'ACCEPTED_LOCAL_EMAIL_FAILED'
        : 'ACCEPTED_LOCAL';
  return NextResponse.json({ ok: true, code }, { status: 202 });
}
