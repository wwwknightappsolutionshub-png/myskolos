import type { Payload } from 'payload';

type Line = { text: string; missing?: boolean };

export const pricePlanSeed: Array<{
  code: string;
  name: string;
  currency: string;
  termAmountKobo: number;
  yearAmountKobo: number;
  studentCap: number;
  includedLines: Line[];
}> = [
  {
    code: 'free',
    name: 'Free',
    currency: 'NGN',
    termAmountKobo: 0,
    yearAmountKobo: 0,
    studentCap: 100,
    includedLines: [
      { text: 'School dashboard' },
      { text: 'Student records (up to 100)' },
      { text: 'Attendance tracking' },
      { text: 'Basic fee tracking' },
      { text: 'Digital receipts' },
      { text: 'Termly report sheets' },
      { text: 'Parent communication', missing: true },
    ],
  },
  {
    code: 'starter',
    name: 'Starter',
    currency: 'NGN',
    termAmountKobo: 4_500_000,
    yearAmountKobo: 16_200_000,
    studentCap: 200,
    includedLines: [
      { text: 'Everything in Free' },
      { text: 'Fee collection recorded on the student bill' },
      { text: 'Instant digital receipts' },
      { text: 'Report sheets with your school identity' },
      { text: 'Parent communication' },
      { text: 'Staff roles & access' },
      { text: 'Finance overview' },
      { text: 'Works through everyday school rhythms' },
    ],
  },
  {
    code: 'growth',
    name: 'Growth',
    currency: 'NGN',
    termAmountKobo: 9_000_000,
    yearAmountKobo: 32_400_000,
    studentCap: 600,
    includedLines: [
      { text: 'Everything in Starter' },
      { text: 'Priority onboarding support' },
      { text: 'Deeper finance overview' },
      { text: 'Bulk operations' },
      { text: 'Multi-class management' },
    ],
  },
];

const nameToCode: Record<string, string> = { free: 'free', starter: 'starter', growth: 'growth' };

export async function seedPricePlans(payload: Payload) {
  const ids = new Map<string, string | number>();
  for (const plan of pricePlanSeed) {
    const existing = await payload.find({
      collection: 'price-plans',
      where: { code: { equals: plan.code } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    });
    const data = { ...plan, _status: 'published' as const };
    if (existing.docs[0]) {
      const updated = await payload.update({
        collection: 'price-plans',
        id: existing.docs[0].id,
        data,
        overrideAccess: true,
      });
      ids.set(plan.code, updated.id);
    } else {
      const created = await payload.create({
        collection: 'price-plans',
        data,
        overrideAccess: true,
      });
      ids.set(plan.code, created.id);
    }
  }

  const home = await payload.find({
    collection: 'pages',
    where: { slug: { equals: 'home' }, _status: { equals: 'published' } },
    limit: 1,
    depth: 0,
    draft: false,
    overrideAccess: true,
  });
  const page = home.docs[0];
  if (!page) return { ids: Object.fromEntries(ids), home: 'missing' };

  const layout = Array.isArray(page.layout) ? page.layout : [];
  const next = layout.map((block) => {
    const row = block as { blockType?: string; plans?: Array<Record<string, unknown>> };
    if (row.blockType !== 'pricingPlans' || !Array.isArray(row.plans)) return block;
    return {
      ...row,
      plans: row.plans.map((card) => {
        const code =
          String(card.planCode || '') ||
          nameToCode[String(card.name || '').trim().toLowerCase()] ||
          '';
        const planId = ids.get(code);
        if (!planId) return card;
        return {
          id: card.id,
          plan: planId,
          planCode: code,
          eyebrow: card.eyebrow,
          featured: card.featured,
          ctaLabel: card.ctaLabel,
          ctaHref: card.ctaHref,
          note: card.note,
        };
      }),
    };
  });

  await payload.update({
    collection: 'pages',
    id: page.id,
    data: { layout: next, _status: 'published' },
    overrideAccess: true,
  });
  return { ids: Object.fromEntries(ids), home: 'linked' };
}
