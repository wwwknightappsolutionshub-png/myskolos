'use client';

import { useEffect, useState } from 'react';

type Plan = {
  code: string;
  name: string;
  description: string;
  monthlyPriceMinor: number;
  annualPriceMinor: number;
  currency: string;
  taxLabel: string;
  taxNote: string;
  modules: string[];
};

function money(minor: number, currency: string) {
  return `${currency} ${(minor / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function PublishedPricing() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void fetch('/api/v1/public/marketing', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('unavailable'))))
      .then((body: { plans?: Plan[] }) => setPlans(body.plans ?? []))
      .catch(() => setFailed(true));
  }, []);

  if (failed) return <p>Published plans could not be loaded.</p>;
  if (!plans) return <p>Loading published plans.</p>;
  if (plans.length === 0) {
    return (
      <p>
        No subscription plan is published. Sample figures stay in the platform owner’s draft records
        and are not a price list. Public paid registration is off.
      </p>
    );
  }
  return (
    <div>
      <p>These figures are editable by the platform owner. They are not tax advice and they do not start a card payment.</p>
      <ul className="mkt-list">
        {plans.map((plan) => (
          <li key={plan.code}>
            <strong>{plan.name}</strong> — {plan.description} Monthly {money(plan.monthlyPriceMinor, plan.currency)}.
            Annual {money(plan.annualPriceMinor, plan.currency)}.
            {plan.taxLabel ? ` Tax label: ${plan.taxLabel}.` : ''} {plan.taxNote} Modules: {plan.modules.join(', ') || 'none listed'}.
          </li>
        ))}
      </ul>
    </div>
  );
}
