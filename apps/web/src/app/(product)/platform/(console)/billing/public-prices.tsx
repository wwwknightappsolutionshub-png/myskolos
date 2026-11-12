'use client';

import { useEffect, useState } from 'react';

type Plan = {
  id: string;
  name: string;
  currency: string;
  termAmountKobo: number;
  yearAmountKobo: number;
  studentCap: number;
  includedLines?: Array<{ text?: string; missing?: boolean }>;
};

export function PublicPriceEditor() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [note, setNote] = useState('These are the prices on the home page and /pricing.');

  useEffect(() => {
    void fetch('/api/price-plans', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('unavailable'))))
      .then((body: { plans?: Plan[] }) => setPlans(body.plans || []))
      .catch(() => setPlans([]));
  }, []);

  async function publish(plan: Plan) {
    const response = await fetch('/api/price-plans', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...plan, publish: true }),
    });
    setNote(response.ok ? `${plan.name} is now the public price. No card charge was started.` : 'The price could not be saved.');
  }

  if (!plans) return <p>Loading the public price list.</p>;
  if (!plans.length) return <p>No public price rows yet.</p>;

  return (
    <section>
      <h2>Public prices</h2>
      <p>{note} Amounts are stored in kobo. This is the same row the marketing editor publishes.</p>
      {plans.map((plan) => (
        <form
          key={plan.id}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void publish({
              ...plan,
              name: String(data.get('name') || plan.name),
              currency: String(data.get('currency') || plan.currency),
              termAmountKobo: Math.round(Number(data.get('term') || 0) * 100),
              yearAmountKobo: Math.round(Number(data.get('year') || 0) * 100),
              studentCap: Math.max(0, Math.trunc(Number(data.get('cap') || 0))),
            });
          }}
        >
          <p>
            <strong>{plan.name}</strong>
          </p>
          <label>
            Name <input name="name" defaultValue={plan.name} />
          </label>
          <label>
            Currency <input name="currency" defaultValue={plan.currency} />
          </label>
          <label>
            Term amount (naira) <input name="term" defaultValue={String(plan.termAmountKobo / 100)} />
          </label>
          <label>
            Year amount (naira) <input name="year" defaultValue={String(plan.yearAmountKobo / 100)} />
          </label>
          <label>
            Student cap <input name="cap" defaultValue={String(plan.studentCap)} />
          </label>
          <button type="submit">Publish price</button>
        </form>
      ))}
    </section>
  );
}
