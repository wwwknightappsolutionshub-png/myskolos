'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { PlatformSection } from '../platform-desk';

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
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/price-plans', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('unavailable'))))
      .then((body: { plans?: Plan[] }) => setPlans(body.plans || []))
      .catch(() => {
        setError('Public price list is unavailable.');
        setPlans([]);
      });
  }, []);

  async function publish(plan: Plan, form: HTMLFormElement) {
    setSavingId(plan.id);
    setError(null);
    setNote(null);
    const data = new FormData(form);
    const payload = {
      ...plan,
      name: String(data.get('name') || plan.name),
      currency: String(data.get('currency') || plan.currency),
      termAmountKobo: Math.round(Number(data.get('term') || 0) * 100),
      yearAmountKobo: Math.round(Number(data.get('year') || 0) * 100),
      studentCap: Math.max(0, Math.trunc(Number(data.get('cap') || 0))),
    };
    try {
      const response = await fetch('/api/price-plans', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...payload, publish: true }),
      });
      if (!response.ok) throw new Error('save failed');
      setNote(`${plan.name} is now the public price. No card charge was started.`);
    } catch {
      setError('The price could not be saved.');
    } finally {
      setSavingId(null);
    }
  }

  if (!plans) {
    return <p className="ms-ov-quiet">Loading home page prices…</p>;
  }

  if (!plans.length) {
    return <p className="ms-empty">No public price rows yet.</p>;
  }

  return (
    <PlatformSection
      className="ms-plat-section--nested"
      title="Home page prices"
      description="Shown on the marketing site and /pricing. Amounts are stored in kobo — enter naira below."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {note ? <Alert tone="info">{note}</Alert> : null}
      <div className="ms-plat-price-tier-grid" role="list">
        {plans.map((plan) => (
          <article key={plan.id} className="ms-plat-price-tier-card" role="listitem">
            <header className="ms-plat-price-tier-head">
              <h3>{plan.name}</h3>
              <span className="ms-plat-price-tier-id">{plan.id}</span>
            </header>
            <form
              className="ms-plat-form-grid ms-plat-form-grid--price-tier"
              onSubmit={(event) => {
                event.preventDefault();
                void publish(plan, event.currentTarget);
              }}
            >
              <TextField name="name" label="Display name" defaultValue={plan.name} required />
              <TextField name="currency" label="Currency" defaultValue={plan.currency} required />
              <TextField
                name="term"
                label="Term amount (₦)"
                defaultValue={String(plan.termAmountKobo / 100)}
                inputMode="decimal"
                required
              />
              <TextField
                name="year"
                label="Year amount (₦)"
                defaultValue={String(plan.yearAmountKobo / 100)}
                inputMode="decimal"
                required
              />
              <TextField
                name="cap"
                label="Student cap"
                defaultValue={String(plan.studentCap)}
                inputMode="numeric"
                required
              />
              <div className="ms-plat-price-tier-actions">
                <Button type="submit" disabled={savingId === plan.id}>
                  {savingId === plan.id ? 'Publishing…' : 'Publish price'}
                </Button>
              </div>
            </form>
          </article>
        ))}
      </div>
    </PlatformSection>
  );
}