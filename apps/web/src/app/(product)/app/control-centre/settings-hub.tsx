'use client';

import { SelectMenu } from '@myskolos/ui';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { SettingsSection } from './settings-catalogue';

export type IntegrationRow = {
  name: string;
  headline: string;
  detail: string;
};

function integrationTone(headline: string): 'live' | 'idle' {
  return headline === 'Connected and active' ? 'live' : 'idle';
}

function cardIsLimited(detail: string): boolean {
  return /\bunavailable\b/i.test(detail);
}

export function SettingsHub({
  sections,
  integrations,
}: {
  sections: SettingsSection[];
  integrations: IntegrationRow[];
}) {
  const [q, setQ] = useState('');
  const [sectionId, setSectionId] = useState('all');

  const stats = useMemo(() => {
    const totalCards = sections.reduce((n, s) => n + s.cards.length, 0);
    const live = integrations.filter((row) => integrationTone(row.headline) === 'live').length;
    return {
      totalCards,
      sectionCount: sections.length,
      integrationsLive: live,
      integrationsPending: integrations.length - live,
    };
  }, [sections, integrations]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return sections
      .filter((section) => sectionId === 'all' || section.id === sectionId)
      .map((section) => ({
        ...section,
        cards: section.cards.filter((card) => {
          if (!needle) return true;
          return `${section.title} ${card.title} ${card.detail}`.toLowerCase().includes(needle);
        }),
      }))
      .filter((section) => section.cards.length > 0);
  }, [sections, q, sectionId]);

  const visibleCardCount = useMemo(
    () => visible.reduce((n, section) => n + section.cards.length, 0),
    [visible],
  );

  const sectionOptions = useMemo(
    () => [
      { value: 'all', label: 'All sections' },
      ...sections.map((section) => ({ value: String(section.id), label: section.title })),
    ],
    [sections],
  );

  return (
    <div className="ms-set-workspace">
      <div className="ms-set-kpis" aria-label="Settings overview">
        <div className="ms-set-kpi">
          <strong>{stats.totalCards}</strong>
          <span>Setting areas</span>
        </div>
        <div className="ms-set-kpi">
          <strong>{stats.sectionCount}</strong>
          <span>Grouped sections</span>
        </div>
        <div className="ms-set-kpi ms-set-kpi--live">
          <strong>{stats.integrationsLive}</strong>
          <span>Integrations active</span>
        </div>
        <div className="ms-set-kpi">
          <strong>{stats.integrationsPending}</strong>
          <span>Not configured</span>
        </div>
      </div>

      <section className="ms-set-panel ms-set-panel--integrations" aria-label="Integration status">
        <header className="ms-set-panel-head">
          <p className="ms-set-kicker">Connections</p>
          <h2>Integrations</h2>
        </header>
        <p className="ms-set-lede">
          A service stays <strong>Not configured</strong> until its existing setup is actually connected. No secret is
          shown here.
        </p>
        <ul className="ms-set-int-grid">
          {integrations.map((row) => {
            const tone = integrationTone(row.headline);
            return (
              <li key={row.name} className="ms-set-int">
                <strong className="ms-set-int-name">{row.name}</strong>
                <span className={`ms-set-int-pill ms-set-int-pill--${tone}`}>{row.headline}</span>
                {row.detail && row.detail !== row.headline ? (
                  <p className="ms-set-int-detail">{row.detail}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      <p className="ms-set-find-label" id="ms-set-find-heading">
        Find a setting
      </p>
      <div className="ms-set-toolbar" aria-labelledby="ms-set-find-heading">
        <div className="ms-set-search">
          <input
            className="ms-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name or description"
            aria-label="Search settings"
          />
        </div>
        <SelectMenu
          className="ms-input ms-set-section-menu"
          value={sectionId}
          aria-label="Settings section"
          onChange={setSectionId}
          options={sectionOptions}
        />
        <p className="ms-set-toolbar-meta" aria-live="polite">
          {visibleCardCount === stats.totalCards
            ? `Showing all ${stats.totalCards}`
            : `${visibleCardCount} of ${stats.totalCards} match`}
        </p>
      </div>

      {visible.length === 0 ? (
        <p className="ms-set-empty" role="status">
          No settings match your search. Clear the search or choose another section.
        </p>
      ) : null}

      <div className="ms-set-zones">
        {visible.map((section) => (
          <section key={section.id} className="ms-set-zone" aria-label={section.title}>
            <header className="ms-set-zone-head">
              <div>
                <p className="ms-set-kicker">Section</p>
                <h2>{section.title}</h2>
              </div>
              <span className="ms-set-zone-count">{section.cards.length} items</span>
            </header>
            {section.note ? <p className="ms-set-note">{section.note}</p> : null}
            <div className="ms-set-card-grid">
              {section.cards.map((card) => (
                <Link
                  key={card.href}
                  href={card.href}
                  className={`ms-set-card${cardIsLimited(card.detail) ? ' is-off' : ''}`}
                >
                  <span className="ms-set-card-copy">
                    <strong>{card.title}</strong>
                    <em>{card.detail}</em>
                  </span>
                  <span className="ms-set-card-go" aria-hidden>
                    Open
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}