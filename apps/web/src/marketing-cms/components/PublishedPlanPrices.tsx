import config from '@payload-config';
import { getPayload } from 'payload';
import { formatKobo, formatStudentCap } from '@/lib/format-kobo';
import { PricingClient } from './interactive/PricingClient';

type Card = {
  id?: string;
  plan?: string | { id?: string } | null;
  planCode?: string | null;
  eyebrow?: string | null;
  name?: string | null;
  priceTerm?: string | null;
  priceYear?: string | null;
  cap?: string | null;
  featured?: boolean | null;
  features?: Array<{ id?: string; text?: string; missing?: boolean }> | null;
  ctaLabel?: string | null;
  ctaHref?: string | null;
  note?: string | null;
};

type PlanDoc = {
  id: string;
  code?: string | null;
  name?: string | null;
  termAmountKobo?: number | null;
  yearAmountKobo?: number | null;
  studentCap?: number | null;
  includedLines?: Array<{ text?: string | null; missing?: boolean | null }> | null;
};

function planIdOf(plan: Card['plan']): string {
  if (!plan) return '';
  if (typeof plan === 'string') return plan;
  return plan.id ? String(plan.id) : '';
}

export async function loadPublishedPricePlans() {
  const payload = await getPayload({ config });
  const result = await payload.find({
    collection: 'price-plans',
    where: { _status: { equals: 'published' } },
    sort: 'code',
    limit: 20,
    depth: 0,
    draft: false,
    overrideAccess: true,
  });
  return result.docs as PlanDoc[];
}

export async function PublishedPriceSection({
  blockId,
  anchorId,
  kicker,
  heading,
  headingEmphasis,
  lede,
  cards,
}: {
  blockId?: string;
  anchorId?: string | null;
  kicker?: string | null;
  heading: string;
  headingEmphasis?: string | null;
  lede?: string | null;
  cards: Card[];
}) {
  const plans = await loadPublishedPricePlans();
  const byId = new Map(plans.map((plan) => [String(plan.id), plan]));
  const byCode = new Map(plans.map((plan) => [String(plan.code || ''), plan]));
  const resolved = cards.map((card) => {
    const plan = byId.get(planIdOf(card.plan)) || byCode.get(String(card.planCode || ''));
    if (!plan) {
      return {
        id: card.id,
        planId: '',
        name: card.name || '',
        termLabel: card.priceTerm || '',
        yearLabel: card.priceYear || '',
        cap: card.cap || '',
        lines: card.features || [],
        eyebrow: card.eyebrow,
        featured: card.featured,
        ctaLabel: card.ctaLabel,
        ctaHref: card.ctaHref,
        note: card.note,
      };
    }
    return {
      id: card.id,
      planId: String(plan.id),
      name: String(plan.name || ''),
      termLabel: formatKobo(Number(plan.termAmountKobo || 0)),
      yearLabel: formatKobo(Number(plan.yearAmountKobo || 0)),
      cap: formatStudentCap(Number(plan.studentCap || 0)),
      lines: (plan.includedLines || []).map((line) => ({ text: line.text, missing: line.missing })),
      eyebrow: card.eyebrow,
      featured: card.featured,
      ctaLabel: card.ctaLabel,
      ctaHref: card.ctaHref,
      note: card.note,
    };
  });

  return (
    <PricingClient
      blockId={blockId}
      anchorId={anchorId}
      kicker={kicker}
      heading={heading}
      headingEmphasis={headingEmphasis}
      lede={lede}
      plans={resolved}
    />
  );
}

export async function PublishedPlanList() {
  const plans = await loadPublishedPricePlans();
  const order = ['free', 'starter', 'growth'];
  const sorted = [...plans].sort((a, b) => order.indexOf(String(a.code)) - order.indexOf(String(b.code)));
  if (!sorted.length) {
    return (
      <p>
        No subscription plan is published. Sample figures stay in draft records and are not a price list. Public paid
        registration is off.
      </p>
    );
  }
  return (
    <div>
      <p>These figures are the published plans. They are not tax advice and they do not start a card payment.</p>
      <ul className="mkt-list">
        {sorted.map((plan) => (
          <li key={plan.id}>
            <strong data-cms-plan={plan.id} data-cms-plan-field="name">
              {plan.name}
            </strong>
            . Term{' '}
            <span data-cms-plan={plan.id} data-cms-plan-field="termAmountKobo">
              {formatKobo(Number(plan.termAmountKobo || 0))}
            </span>
            . Year{' '}
            <span data-cms-plan={plan.id} data-cms-plan-field="yearAmountKobo">
              {formatKobo(Number(plan.yearAmountKobo || 0))}
            </span>
            . {formatStudentCap(Number(plan.studentCap || 0))}.{' '}
            {(plan.includedLines || []).map((line) => line.text).filter(Boolean).join(', ')}.
          </li>
        ))}
      </ul>
    </div>
  );
}
