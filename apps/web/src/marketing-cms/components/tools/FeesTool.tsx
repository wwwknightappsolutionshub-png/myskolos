'use client';

import React, { useMemo, useState } from 'react';

type FeeItem = { id: number; name: string; amount: string; kind: 'termly' | 'one-off' };

let nextId = 1;

const naira = (value: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(Math.round(value));

export function FeesTool() {
  const [items, setItems] = useState<FeeItem[]>([
    { id: nextId++, name: 'Tuition', amount: '85000', kind: 'termly' },
    { id: nextId++, name: 'Development levy', amount: '10000', kind: 'termly' },
    { id: nextId++, name: 'PTA levy', amount: '5000', kind: 'termly' },
    { id: nextId++, name: 'Uniforms and books', amount: '25000', kind: 'one-off' },
  ]);
  const [students, setStudents] = useState('120');
  const [sibling, setSibling] = useState('10');
  const [instalments, setInstalments] = useState('1');

  const totals = useMemo(() => {
    const parsed = items.map((item) => ({
      ...item,
      amountNum: Number(item.amount),
    }));
    const termly = parsed.filter((i) => i.kind === 'termly').reduce((sum, i) => sum + (Number.isFinite(i.amountNum) && i.amountNum > 0 ? i.amountNum : 0), 0);
    const oneOff = parsed.filter((i) => i.kind === 'one-off').reduce((sum, i) => sum + (Number.isFinite(i.amountNum) && i.amountNum > 0 ? i.amountNum : 0), 0);
    const studentCount = Math.max(1, Number(students) || 1);
    const discount = Math.min(100, Math.max(0, Number(sibling) || 0)) / 100;
    const parts = Math.max(1, Math.min(6, Number(instalments) || 1));
    const firstChildFirstTerm = termly + oneOff;
    const secondChildFirstTerm = termly * (1 - discount) + oneOff;
    const fullSession = termly * 3 + oneOff;
    const expectedPerTerm = termly * studentCount;
    const instalment = firstChildFirstTerm / parts;
    return {
      termly,
      firstChildFirstTerm,
      secondChildFirstTerm,
      fullSession,
      expectedPerTerm,
      instalmentLabel: parts > 1 ? `${parts} instalments of ${naira(instalment)}` : 'Paid in one instalment',
    };
  }, [items, students, sibling, instalments]);

  return (
    <section className="band tools-section">
      <div className="band-inner tool-panel">
        <div className="tool-controls">
          <label>
            Students
            <input type="number" min={1} value={students} onChange={(e) => setStudents(e.target.value)} />
          </label>
          <label>
            Sibling discount %
            <input type="number" min={0} max={100} value={sibling} onChange={(e) => setSibling(e.target.value)} />
          </label>
          <label>
            Instalments
            <select value={instalments} onChange={(e) => setInstalments(e.target.value)}>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="tool-table-wrap">
          <table className="tool-table">
            <thead>
              <tr>
                <th>Fee item</th>
                <th>Amount (₦)</th>
                <th>Cadence</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) => setItems((prev) => prev.map((r) => (r.id === item.id ? { ...r, name: e.target.value } : r)))}
                      placeholder="Fee item"
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      value={item.amount}
                      onChange={(e) => setItems((prev) => prev.map((r) => (r.id === item.id ? { ...r, amount: e.target.value } : r)))}
                    />
                  </td>
                  <td>
                    <select
                      value={item.kind}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r) => (r.id === item.id ? { ...r, kind: e.target.value as 'termly' | 'one-off' } : r)),
                        )
                      }
                    >
                      <option value="termly">Every term</option>
                      <option value="one-off">Once a session</option>
                    </select>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="tool-x"
                      aria-label="Remove fee item"
                      onClick={() =>
                        setItems((prev) =>
                          prev.length <= 1
                            ? prev.map((r) => ({ ...r, name: '', amount: '', kind: 'termly' as const }))
                            : prev.filter((r) => r.id !== item.id),
                        )
                      }
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          className="btn btn-soft"
          onClick={() => setItems((prev) => [...prev, { id: nextId++, name: '', amount: '', kind: 'termly' }])}
        >
          Add fee item
        </button>
        <dl className="tool-totals">
          <div>
            <dt>Termly fees</dt>
            <dd>{naira(totals.termly)}</dd>
          </div>
          <div>
            <dt>First child, first term</dt>
            <dd>{naira(totals.firstChildFirstTerm)}</dd>
          </div>
          <div>
            <dt>Full session (1 child)</dt>
            <dd>{naira(totals.fullSession)}</dd>
          </div>
          <div>
            <dt>Sibling first term</dt>
            <dd>{naira(totals.secondChildFirstTerm)}</dd>
          </div>
          <div>
            <dt>School termly collection</dt>
            <dd>{naira(totals.expectedPerTerm)}</dd>
          </div>
          <div>
            <dt>Instalments</dt>
            <dd>{totals.instalmentLabel}</dd>
          </div>
        </dl>
        <p className="tool-note">Browser-only. Nothing you type leaves this device.</p>
      </div>
    </section>
  );
}
