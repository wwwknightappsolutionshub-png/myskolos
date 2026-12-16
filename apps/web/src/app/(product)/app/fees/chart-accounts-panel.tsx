'use client';

import type { FormEvent } from 'react';
import { SelectMenu } from '@myskolos/ui';

export type ChartAccountRow = {
  id: string;
  code: string;
  name: string;
  type: string;
  parentId: string | null;
  active: boolean;
  system: boolean;
  depth: number;
  postedLineCount: number;
};

const TYPE_LABELS: Record<string, string> = {
  asset: 'Asset',
  liability: 'Liability',
  equity: 'Equity',
  income: 'Income',
  expense: 'Expense',
};

const TYPE_OPTIONS = Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }));

function typeClass(type: string): string {
  return `ms-coa-type ms-coa-type--${type}`;
}

export function ChartAccountsPanel({
  accounts,
  chartCode,
  chartName,
  chartType,
  chartParentId,
  busy,
  onChartCode,
  onChartName,
  onChartType,
  onChartParentId,
  onSubmit,
  onToggleActive,
}: {
  accounts: ChartAccountRow[];
  chartCode: string;
  chartName: string;
  chartType: string;
  chartParentId: string;
  busy: boolean;
  onChartCode: (v: string) => void;
  onChartName: (v: string) => void;
  onChartType: (v: string) => void;
  onChartParentId: (v: string) => void;
  onSubmit: (e: FormEvent) => void;
  onToggleActive: (id: string, active: boolean) => void;
}) {
  const activeCount = accounts.filter((a) => a.active).length;
  const inactiveCount = accounts.length - activeCount;
  const withPosted = accounts.filter((a) => a.postedLineCount > 0).length;

  return (
    <div className="ms-coa">
      <section className="ms-coa-summary" aria-label="Chart overview">
        <article className="ms-coa-stat">
          <span className="ms-coa-stat-label">Accounts on chart</span>
          <span className="ms-coa-stat-value">{accounts.length}</span>
          <span className="ms-coa-stat-hint">School-local codes only</span>
        </article>
        <article className="ms-coa-stat">
          <span className="ms-coa-stat-label">Active</span>
          <span className="ms-coa-stat-value">{activeCount}</span>
          <span className="ms-coa-stat-hint">
            {inactiveCount > 0 ? `${inactiveCount} inactive` : 'All accounts usable'}
          </span>
        </article>
        <article className="ms-coa-stat">
          <span className="ms-coa-stat-label">With posted lines</span>
          <span className="ms-coa-stat-value">{withPosted}</span>
          <span className="ms-coa-stat-hint">History keeps the code it used</span>
        </article>
      </section>

      <div className="ms-coa-layout">
        <aside className="ms-led-dock ms-coa-compose" id="coa-compose">
          <header className="ms-led-dock-head">
            <div>
              <h2>Compose account</h2>
              <p className="ms-led-meta">Add a code journals can post to. Not IFRS or a bank chart.</p>
            </div>
          </header>
          <form className="ms-led-form ms-coa-form" onSubmit={onSubmit}>
            <label className="ms-label" htmlFor="chart-code">
              Code
              <input
                id="chart-code"
                className="ms-input"
                value={chartCode}
                maxLength={16}
                required
                disabled={busy}
                onChange={(e) => onChartCode(e.target.value)}
              />
            </label>
            <label className="ms-label" htmlFor="chart-name">
              Name
              <input
                id="chart-name"
                className="ms-input"
                value={chartName}
                maxLength={80}
                required
                disabled={busy}
                onChange={(e) => onChartName(e.target.value)}
              />
            </label>
            <label className="ms-label" htmlFor="chart-type">
              Type
              <SelectMenu
                id="chart-type"
                className="ms-input"
                value={chartType}
                disabled={busy}
                onChange={(v) => {
                  onChartType(v);
                  onChartParentId('');
                }}
                options={TYPE_OPTIONS}
              />
            </label>
            <label className="ms-label" htmlFor="chart-parent">
              Parent (optional)
              <SelectMenu
                id="chart-parent"
                className="ms-input"
                value={chartParentId}
                disabled={busy}
                onChange={onChartParentId}
                options={[
                  { value: '', label: 'None — top level' },
                  ...accounts
                    .filter((a) => a.type === chartType && a.active)
                    .map((a) => ({
                      value: String(a.id),
                      label: `${'— '.repeat(a.depth)}${a.code} ${a.name}`,
                    })),
                ]}
              />
            </label>
            <button type="submit" className="ms-led-primary ms-coa-save" disabled={busy}>
              Save account
            </button>
          </form>
        </aside>

        <section className="ms-led-board ms-coa-register" aria-labelledby="coa-register-title">
          <header className="ms-led-board-head">
            <div>
              <h2 id="coa-register-title">Ledger register</h2>
              <p className="ms-led-meta">
                Deactivate accounts you no longer use; posted lines stay tied to their code.
              </p>
            </div>
            <span className="ms-coa-register-count">{accounts.length} total</span>
          </header>

          {accounts.length === 0 ? (
            <p className="ms-coa-empty">No accounts on this school chart yet. Add the first code on the left.</p>
          ) : (
            <div className="ms-plat-table-wrap ms-coa-table-wrap">
              <table className="ms-plat-table ms-coa-table">
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Name</th>
                    <th scope="col">Type</th>
                    <th scope="col">Status</th>
                    <th scope="col">Posted lines</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((a) => (
                    <tr key={a.id} className={a.active ? '' : 'ms-coa-row--inactive'}>
                      <td className="ms-coa-code">
                        <span style={{ paddingLeft: `${a.depth * 0.65}rem` }}>{a.code}</span>
                      </td>
                      <td>
                        {a.name}
                        {a.system ? <span className="ms-coa-seeded">seeded</span> : null}
                      </td>
                      <td>
                        <span className={typeClass(a.type)}>{TYPE_LABELS[a.type] ?? a.type}</span>
                      </td>
                      <td>
                        <span
                          className={
                            a.active ? 'ms-sg-status ms-sg-status-ok' : 'ms-sg-status ms-sg-status-pending'
                          }
                        >
                          {a.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="ms-coa-posted">{a.postedLineCount}</td>
                      <td>
                        <button
                          type="button"
                          className="ms-led-secondary"
                          disabled={busy}
                          onClick={() => onToggleActive(a.id, !a.active)}
                        >
                          {a.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}