import { NextResponse } from 'next/server';
import {
  consumeContactRateLimit,
  hashContactIp,
  isContactHoneypotTripped,
  isMarketingContactOriginAllowed,
  validateContactInput,
} from '../../../../lib/marketing-contact';
import { resolveTrustedClientIp } from '../../../../lib/trusted-client-ip';

export const runtime = 'nodejs';

const INGEST_TIMEOUT_MS = 15_000;

function nestErrorMessage(body: Record<string, unknown> | null, fallback: string): string {
  if (!body) return fallback;
  const m = body.message;
  if (typeof m === 'string' && m.trim()) return m;
  if (m && typeof m === 'object' && typeof (m as { message?: string }).message === 'string') {
    return (m as { message: string }).message;
  }
  return fallback;
}

async function forwardToApiIngest(
  value: { name: string; email: string; organisation: string; message: string },
  ipHash: string,
): Promise<
  | { ok: true; welcomeDispatch?: string; opsMail?: string }
  | { ok: false; status: number; code: string; message: string }
> {
  const secret = process.env.MARKETING_CONTACT_INGEST_SECRET?.trim();
  const apiBase = (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000').replace(/\/$/, '');
  if (!secret || secret.length < 32) {
    return {
      ok: false,
      status: 503,
      code: 'CONTACT_INGEST_UNAVAILABLE',
      message: 'Contact inquiry storage is not configured on this host.',
    };
  }

  let res: Response;
  try {
    res = await fetch(`${apiBase}/api/v1/internal/marketing/contact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-MySkolOS-Marketing-Ingest': secret,
      },
      body: JSON.stringify({
        name: value.name,
        email: value.email,
        organisation: value.organisation,
        message: value.message,
        ipHash,
      }),
      signal: AbortSignal.timeout(INGEST_TIMEOUT_MS),
    });
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'INGEST_UNAVAILABLE',
      message: 'Contact inquiry storage is temporarily unavailable. Try again later.',
    };
  }

  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const message = nestErrorMessage(
      body,
      'Unable to store inquiry. Check your details and try again.',
    );
    const code =
      typeof body?.code === 'string'
        ? body.code
        : res.status === 429
          ? 'RATE_LIMITED'
          : 'INGEST_FAILED';
    const status =
      res.status === 403 ? 400 : res.status === 429 ? 429 : res.status >= 500 ? 503 : res.status;
    return { ok: false, status, code, message };
  }
  return {
    ok: true,
    welcomeDispatch: String(body?.welcomeDispatch ?? ''),
    opsMail: String(body?.opsMail ?? ''),
  };
}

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

  if (isContactHoneypotTripped(raw)) {
    return NextResponse.json({ ok: true, code: 'ACCEPTED', welcomeDispatched: false }, { status: 202 });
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

  const ingest = await forwardToApiIngest(validated.value, rateKey);
  if (!ingest.ok) {
    return NextResponse.json(
      { ok: false, code: ingest.code, message: ingest.message },
      { status: ingest.status },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      code: 'ACCEPTED',
      welcomeDispatched:
        ingest.welcomeDispatch === 'outbox' || ingest.welcomeDispatch === 'smtp_sent',
    },
    { status: 202 },
  );
}