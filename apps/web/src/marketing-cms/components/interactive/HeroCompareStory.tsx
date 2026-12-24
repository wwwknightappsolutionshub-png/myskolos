'use client';

import React, { useEffect, useState } from 'react';
import { BrandMark } from '@myskolos/ui';
import { MYSKOLOS_TAGLINE } from '../../hero-v6-defaults';

const BEATS = [
  {
    chapter: 'Fees',
    before: {
      file: 'fees_2025_FINAL_v3.xlsx',
      rows: [
        ['Ada M.', 'JSS2', '#REF!'],
        ['Balance', '???', 'copy paste'],
      ],
      note: 'Invoice lives in a workbook',
    },
    after: {
      kicker: 'Accounts',
      title: 'Fees & ledger',
      stats: [
        { label: 'Collected', value: '₦4.2M' },
        { label: 'Due', value: '₦810K' },
        { label: 'Term', value: '2' },
      ],
      table: { head: ['Pupil', 'Class', 'Status'], row: ['Ada M.', 'JSS 2B', 'Paid'], highlight: true },
    },
  },
  {
    chapter: 'Results',
    before: {
      file: 'results_TERM2_bkup.xlsx',
      rows: [
        ['Ada Mohammed', 'ENG B+', 'name mismatch'],
        ['Class list', 'old export', '—'],
      ],
      note: 'Grades in another file',
    },
    after: {
      kicker: 'Academics',
      title: 'Results release',
      stats: [
        { label: 'Released', value: '312' },
        { label: 'Pending', value: '18' },
        { label: 'Class', value: 'JSS 2' },
      ],
      table: { head: ['Pupil', 'ENG', 'MAT'], row: ['Ada M.', 'B+', 'A'], highlight: true },
    },
  },
  {
    chapter: 'Families',
    before: {
      file: 'parent_list_whatsapp.csv',
      rows: [
        ['Ada M??', 'fees unclear', 'not sent'],
        ['080…', 'manual', '—'],
      ],
      note: 'Parents on a side channel',
    },
    after: {
      kicker: 'Families',
      title: 'Parent portal',
      stats: [{ label: 'Guardians linked', value: '1,204' }],
      table: { head: ['Guardian', 'Child', 'Feed'], row: ['Mrs Ada M.', 'Ada M.', '2 new'], highlight: true },
    },
  },
  {
    chapter: 'One record',
    before: {
      file: 'Three versions of Ada',
      rows: [
        ['Fees sheet', 'Results sheet', 'Parent list'],
        ['No single answer', '—', '—'],
      ],
      note: 'Staff reconcile by hand',
    },
    after: {
      kicker: 'Unified',
      title: 'One learner thread',
      stats: [],
      table: {
        head: ['Pupil', 'Fees', 'Results', 'Family'],
        row: ['Ada M. · JSS 2B', 'Paid', 'Released', 'Linked'],
        highlight: true,
      },
    },
  },
] as const;

const INTERVAL_MS = 4800;

export function HeroCompareStory() {
  const [beat, setBeat] = useState(0);
  const [motionOk, setMotionOk] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setMotionOk(!mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!motionOk) return;
    const id = window.setInterval(() => {
      setBeat((b) => (b + 1) % BEATS.length);
    }, INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [motionOk]);

  const active = BEATS[beat] ?? BEATS[0];

  return (
    <div className="hero-compare" aria-live="polite">
      <div className="hero-compare-frame">
        <div className="hero-compare-brandbar" aria-hidden="true">
          <BrandMark className="hero-compare-mark" size={32} />
          <span className="hero-compare-wordmark">MySkolOS</span>
          <span className="hero-compare-brandbar-rule" />
          <span className="hero-compare-brandbar-tag">{MYSKOLOS_TAGLINE}</span>
        </div>
        <div className="hero-compare-chapters" role="tablist" aria-label="Comparison chapters">
          {BEATS.map((b, i) => (
            <button
              key={b.chapter}
              type="button"
              role="tab"
              aria-selected={i === beat}
              className={`hero-compare-chapter${i === beat ? ' is-active' : ''}`}
              onClick={() => setBeat(i)}
            >
              {b.chapter}
            </button>
          ))}
        </div>
        <div className="hero-compare-stage">
          <div className="hero-compare-pane hero-compare-before">
            <span className="hero-compare-tag hero-compare-tag--before">Before</span>
            <div className="hero-compare-doc" key={`b-${beat}`}>
              <p className="hero-compare-filename">{active.before.file}</p>
              <table className="hero-compare-snippet">
                <tbody>
                  {active.before.rows.map((row) => (
                    <tr key={row.join('-')}>
                      {row.map((cell) => (
                        <td key={cell}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="hero-compare-note">{active.before.note}</p>
            </div>
            {beat === 3 ? (
              <p className="hero-compare-chaos" role="status">
                3 files · 3 spellings
              </p>
            ) : null}
          </div>

          <div className="hero-compare-rail" aria-hidden="true">
            <span className="hero-compare-rail-dot" />
          </div>

          <div className="hero-compare-pane hero-compare-after">
            <span className="hero-compare-tag hero-compare-tag--after">MySkolOS</span>
            <div className="hero-compare-app" key={`a-${beat}`}>
              <p className="hero-compare-kicker">{active.after.kicker}</p>
              <h2 className="hero-compare-view-title">{active.after.title}</h2>
              {active.after.stats.length > 0 ? (
                <div className="hero-compare-stats">
                  {active.after.stats.map((s) => (
                    <div className="hero-compare-stat" key={s.label}>
                      <span>{s.label}</span>
                      <strong>{s.value}</strong>
                    </div>
                  ))}
                </div>
              ) : null}
              <table className="hero-compare-table">
                <thead>
                  <tr>
                    {active.after.table.head.map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className={active.after.table.highlight ? 'is-highlight' : undefined}>
                    {active.after.table.row.map((cell) => (
                      <td key={cell}>{cell}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <p className="hero-compare-caption">
        <span className="hero-compare-caption-mark" aria-hidden="true" />
        Synthetic learner data · same story on both sides
      </p>
    </div>
  );
}