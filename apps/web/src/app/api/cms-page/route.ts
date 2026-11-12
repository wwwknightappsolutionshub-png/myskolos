import config from '@payload-config';
import { NextResponse } from 'next/server';
import { getPayload } from 'payload';

export async function POST(request: Request) {
  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: request.headers });
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });

  const body = (await request.json()) as { id?: string; layout?: unknown[]; publish?: boolean; planIds?: string[] };
  if (!body.id || !Array.isArray(body.layout)) {
    return NextResponse.json({ error: 'Page and layout are required.' }, { status: 400 });
  }

  if (body.publish && Array.isArray(body.planIds)) {
    for (const planId of body.planIds) {
      const id = /^\d+$/.test(String(planId)) ? Number(planId) : planId;
      const current = await payload.findByID({
        collection: 'price-plans',
        id,
        draft: true,
        overrideAccess: false,
        user,
      });
      await payload.update({
        collection: 'price-plans',
        id,
        draft: false,
        overrideAccess: false,
        user,
        data: {
          name: current.name,
          currency: current.currency,
          termAmountKobo: current.termAmountKobo,
          yearAmountKobo: current.yearAmountKobo,
          studentCap: current.studentCap,
          includedLines: current.includedLines,
          _status: 'published',
        },
      });
    }
  }

  const updated = await payload.update({
    collection: 'pages',
    id: body.id,
    data: body.publish ? { layout: body.layout, _status: 'published' } : { layout: body.layout },
    draft: !body.publish,
    overrideAccess: false,
    user,
  });

  return NextResponse.json({ ok: true, status: updated._status || 'draft' });
}
