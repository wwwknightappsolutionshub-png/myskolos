import { NextResponse } from 'next/server';
import {
  appendLocalContactInquiry,
  consumeContactRateLimit,
  hashContactIp,
  validateContactInput,
} from '../../../../lib/marketing-contact';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for');
  const ip =
    forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip')?.trim() || 'unknown';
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

  return NextResponse.json({ ok: true, code: 'ACCEPTED_LOCAL' }, { status: 202 });
}
