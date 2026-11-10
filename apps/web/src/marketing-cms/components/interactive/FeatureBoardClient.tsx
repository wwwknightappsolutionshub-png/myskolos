'use client';

import React, { useState } from 'react';

type Panel = {
  id?: string | null;
  key?: string | null;
  tabLabel?: string | null;
  kicker?: string | null;
  title?: string | null;
  body?: string | null;
  ctaLabel?: string | null;
  ctaHref?: string | null;
  steps?: Array<{ id?: string | null; label?: string | null }> | null;
};

export function FeatureBoardClient({
  anchorId,
  panels,
}: {
  anchorId?: string | null;
  panels: Panel[];
}) {
  const firstKey = panels[0]?.key || 'panel-0';
  const [active, setActive] = useState(firstKey);

  return (
    <section className="feature-deep" aria-label="Feature details" id={anchorId || 'feature-board'}>
      <div className="band-inner">
        <div className="feature-board">
          <div className="feature-board-tabs" role="tablist" aria-label="Feature lanes">
            {panels.map((panel, i) => {
              const key = panel.key || `panel-${i}`;
              const on = key === active;
              return (
                <button
                  key={panel.id || key}
                  type="button"
                  className={`feature-board-tab${on ? ' is-active' : ''}`}
                  role="tab"
                  aria-selected={on}
                  onClick={() => setActive(key)}
                >
                  {panel.tabLabel}
                </button>
              );
            })}
          </div>
          <div className="feature-board-stage">
            {panels.map((panel, i) => {
              const key = panel.key || `panel-${i}`;
              const on = key === active;
              const steps = Array.isArray(panel.steps) ? panel.steps : [];
              return (
                <article
                  key={panel.id || key}
                  className={`feature-board-panel${on ? ' is-active' : ''}`}
                  role="tabpanel"
                  hidden={!on}
                >
                  <div className="feature-board-main">
                    {panel.kicker ? <p className="kicker">{panel.kicker}</p> : null}
                    <h2 className="display">{panel.title}</h2>
                    <p>{panel.body}</p>
                    {panel.ctaHref && panel.ctaLabel ? (
                      <a className="btn btn-soft" href={panel.ctaHref}>
                        {panel.ctaLabel}
                      </a>
                    ) : null}
                  </div>
                  <aside className="feature-board-rail">
                    <p className="feature-board-rail-label">In this lane</p>
                    <ol className="feature-board-steps">
                      {steps.map((step, si) => (
                        <li key={step.id || si}>
                          <span>{String(si + 1).padStart(2, '0')}</span> {step.label}
                        </li>
                      ))}
                    </ol>
                  </aside>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
