'use client';

import { SelectMenu } from '@myskolos/ui';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { ReportCard } from './reports-catalogue';

export type { ReportCard };

export function ReportsHub({ cards }: { cards: ReportCard[] }) {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const categories = ['All', ...Array.from(new Set(cards.map((card) => card.category)))];
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return cards.filter((card) => {
      if (category !== 'All' && card.category !== category) return false;
      if (!needle) return true;
      return `${card.title} ${card.detail} ${card.category}`.toLowerCase().includes(needle);
    });
  }, [cards, q, category]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of cards) map.set(c.category, (map.get(c.category) ?? 0) + 1);
    return map;
  }, [cards]);

  return (
    <section className="ms-hub" aria-label="Reports">
      <header className="ms-hub-hero">
        <h2>Generate and open reports</h2>
        <p>
          Each card opens its report on its own page. Figures use your school&apos;s saved data only — no sample
          KPIs. Recording, academic, attendance, and enrolment summaries live under Reports &amp; Performance.
        </p>
      </header>
      <div className="ms-hub-cats" role="tablist" aria-label="Report categories">
        {categories.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={category === item}
            className={category === item ? 'is-active' : undefined}
            onClick={() => setCategory(item)}
          >
            {item}
            {item !== 'All' ? ` (${counts.get(item) ?? 0})` : ''}
          </button>
        ))}
      </div>
      <div className="ms-hub-tools">
        <input
          className="ms-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search reports by title"
          aria-label="Search reports"
        />
        <SelectMenu className="ms-input" value={category} aria-label="Report category" onChange={setCategory} options={[...categories.map((item) => ({ value: String(item), label: item }))]} />
      </div>
      {visible.length === 0 ? (
        <p>No reports match.</p>
      ) : (
        <ul className="ms-hub-cards">
          {visible.map((card) => (
            <li key={card.id}>
              <p>{card.category}</p>
              <h2>{card.title}</h2>
              <span>{card.detail}</span>
              <Link className="ms-hub-open" href={card.href}>
                Open report
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
