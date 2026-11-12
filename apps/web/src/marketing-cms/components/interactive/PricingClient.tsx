'use client';

import React, { useState } from 'react';

type Plan = {
  id?: string | null;
  planId?: string | null;
  eyebrow?: string | null;
  name?: string | null;
  termLabel?: string | null;
  yearLabel?: string | null;
  cap?: string | null;
  featured?: boolean | null;
  lines?: Array<{ id?: string | null; text?: string | null; missing?: boolean | null }> | null;
  ctaLabel?: string | null;
  ctaHref?: string | null;
  note?: string | null;
};

export function PricingClient({
  blockId,
  anchorId,
  heading,
  headingEmphasis,
  lede,
  plans,
}: {
  blockId?: string;
  anchorId?: string | null;
  kicker?: string | null;
  heading: string;
  headingEmphasis?: string | null;
  lede?: string | null;
  plans: Plan[];
}) {
  const [period, setPeriod] = useState<'term' | 'year'>('term');

  return (
    <section className="band band-alt" id={anchorId || 'pricing'} aria-labelledby="pricing-heading">
      <div className="band-inner">
        <div className="pricing-intro">
          <div>
            <h2
              id="pricing-heading"
              className="display section-title"
              data-cms-block={blockId}
              data-cms-field="heading"
            >
              {heading}
              {headingEmphasis ? <span className="pricing-em"> {headingEmphasis}</span> : null}
            </h2>
          </div>
          {lede ? <p className="lede pricing-lede">{lede}</p> : null}
        </div>

        <div className="pricing-toggle" role="group" aria-label="Billing period">
          <button
            type="button"
            className={`pricing-period${period === 'term' ? ' is-active' : ''}`}
            aria-pressed={period === 'term'}
            onClick={() => setPeriod('term')}
          >
            Per term
          </button>
          <button
            type="button"
            className={`pricing-period${period === 'year' ? ' is-active' : ''}`}
            aria-pressed={period === 'year'}
            onClick={() => setPeriod('year')}
          >
            Per year <span className="pricing-save">Save 10%</span>
          </button>
        </div>

        <div className="pricing-grid">
          {plans.map((plan) => {
            const features = Array.isArray(plan.lines) ? plan.lines : [];
            const amountField = period === 'year' ? 'yearAmountKobo' : 'termAmountKobo';
            return (
              <article
                key={plan.id || plan.name}
                className={`price-card${plan.featured ? ' price-card--featured' : ''}`}
              >
                {plan.eyebrow ? (
                  <p className={`price-eyebrow${plan.featured ? ' price-eyebrow--star' : ''}`}>{plan.eyebrow}</p>
                ) : null}
                <h3 className="display price-name" data-cms-plan={plan.planId || undefined} data-cms-plan-field="name">
                  {plan.name}
                </h3>
                <p className="price-amount">
                  <span
                    className="price-value"
                    data-cms-plan={plan.planId || undefined}
                    data-cms-plan-field={plan.planId ? amountField : undefined}
                  >
                    {period === 'year' ? plan.yearLabel : plan.termLabel}
                  </span>
                  <span className="price-unit">{period === 'year' ? '/year' : '/term'}</span>
                </p>
                {plan.cap ? <p className="price-cap">{plan.cap}</p> : null}
                <ul className="price-features">
                  {features.map((f, i) => (
                    <li key={f.id || i} className={f.missing ? 'is-missing' : undefined}>
                      {f.text}
                    </li>
                  ))}
                </ul>
                {plan.ctaHref && plan.ctaLabel ? (
                  <a className={plan.featured ? 'btn btn-action' : 'btn btn-ghost-ink'} href={plan.ctaHref}>
                    {plan.ctaLabel}
                  </a>
                ) : null}
                {plan.note ? <p className="price-note">{plan.note}</p> : null}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
