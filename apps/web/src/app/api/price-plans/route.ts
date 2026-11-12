import config from '@payload-config';
import { NextResponse } from 'next/server';
import { getPayload } from 'payload';
import { fetchPlatformMe } from '@/lib/platform-session';

async function allowed(request: Request) {
  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: request.headers });
  if (user) return { payload, user };
  const platform = await fetchPlatformMe();
  if (!platform) return null;
  return { payload, user: null };
}

export async function GET(request: Request) {
  const auth = await allowed(request);
  if (!auth) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  const result = await auth.payload.find({
    collection: 'price-plans',
    depth: 0,
    draft: true,
    limit: 20,
    overrideAccess: true,
    sort: 'code',
  });
  return NextResponse.json({ plans: result.docs });
}

export async function POST(request: Request) {
  const auth = await allowed(request);
  if (!auth) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  const body = (await request.json()) as {
    id?: string;
    name?: string;
    currency?: string;
    termAmountKobo?: number;
    yearAmountKobo?: number;
    studentCap?: number;
    includedLines?: Array<{ text?: string; missing?: boolean }>;
    publish?: boolean;
  };
  if (!body.id) return NextResponse.json({ error: 'Plan is required.' }, { status: 400 });
  const id = /^\d+$/.test(String(body.id)) ? Number(body.id) : body.id;
  const term = Math.max(0, Math.trunc(Number(body.termAmountKobo ?? 0)));
  const year = Math.max(0, Math.trunc(Number(body.yearAmountKobo ?? 0)));
  const updated = await auth.payload.update({
    collection: 'price-plans',
    id,
    draft: !body.publish,
    overrideAccess: true,
    data: {
      ...(body.name ? { name: body.name } : {}),
      ...(body.currency ? { currency: body.currency } : {}),
      termAmountKobo: term,
      yearAmountKobo: year,
      studentCap: Math.max(0, Math.trunc(Number(body.studentCap ?? 0))),
      includedLines: (body.includedLines || [])
        .map((line) => ({ text: String(line.text || '').trim(), missing: Boolean(line.missing) }))
        .filter((line) => line.text),
      ...(body.publish ? { _status: 'published' as const } : {}),
    },
  });
  return NextResponse.json({ ok: true, status: updated._status || 'draft' });
}
