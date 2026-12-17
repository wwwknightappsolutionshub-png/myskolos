'use client';

import { ReactNode, useEffect, useState } from 'react';
import Link from 'next/link';
import { browserApi } from '@/lib/browser-api';

export type HubSnapshot = {
  termName: string;
  startsOn: string | null;
  endsOn: string | null;
  invoicedKobo: number;
  collectedKobo: number;
  outstandingKobo: number;
  expensesKobo: number;
  netPositionKobo: number;
  collectionRatePercent: number;
  debtorCount: number;
  invoiceCount: number;
  unpaidInvoiceCount: number;
  billingWeek: number;
  billingWeekCount: number;
  weeks: Array<{ week: number; invoicedKobo: number; collectedKobo: number }>;
  byClass: Array<{
    className: string;
    invoicedKobo: number;
    collectedKobo: number;
    outstandingKobo: number;
  }>;
};

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}₦${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, '0')}`;
}

const CLASS_COLORS = ['#00203f', '#004e89', '#007ea7', '#3d8ead', '#6aa8c2', '#1f4e79', '#0a7a8c', '#4f6d7a'];

type DonutSlice = { label: string; value: number; color: string };

function Gauge({ percent, label, note }: { percent: number; label: string; note: string }) {
  const p = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const r = 38;
  const c = 2 * Math.PI * r;
  const dash = (p / 100) * c;
  return (
    <article className="ms-fin-gauge">
      <svg viewBox="0 0 108 108" role="img" aria-label={`${label} ${p} percent`}>
        <circle cx="54" cy="54" r={r} fill="none" stroke="#e6ece9" strokeWidth="10" />
        <circle
          cx="54"
          cy="54"
          r={r}
          fill="none"
          stroke="#007ea7"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
          transform="rotate(-90 54 54)"
        />
        <text x="54" y="58" textAnchor="middle" className="ms-fin-gauge-num">
          {p}%
        </text>
      </svg>
      <h3>{label}</h3>
      <p>{note}</p>
    </article>
  );
}

function Donut({
  slices,
  centre,
  centreNote,
  format,
  stacked,
}: {
  slices: DonutSlice[];
  centre: string;
  centreNote: string;
  format: (value: number) => string;
  stacked?: boolean;
}) {
  const usable = slices.filter((s) => s.value > 0);
  const total = usable.reduce((sum, s) => sum + s.value, 0);
  const r = 36;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className={stacked ? 'ms-fin-donut ms-fin-donut--stack' : 'ms-fin-donut'}>
      <svg viewBox="0 0 120 120" role="img" aria-label={centreNote}>
        <circle cx="60" cy="60" r={r} fill="none" stroke="#eef2f0" strokeWidth="16" />
        {total > 0
          ? usable.map((slice) => {
              const len = (slice.value / total) * c;
              const el = (
                <circle
                  key={slice.label}
                  cx="60"
                  cy="60"
                  r={r}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth="16"
                  strokeDasharray={`${len} ${c}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 60 60)"
                />
              );
              offset += len;
              return el;
            })
          : null}
        <text x="60" y="56" textAnchor="middle" className="ms-fin-donut-centre">
          {centre}
        </text>
        <text x="60" y="72" textAnchor="middle" className="ms-fin-donut-sub">
          {centreNote}
        </text>
      </svg>
      {usable.length === 0 ? (
        <p className="ms-fin-empty">No posted amounts for this chart yet.</p>
      ) : (
        <ul className="ms-fin-donut-legend">
          {usable.map((slice) => (
            <li key={slice.label}>
              <i style={{ background: slice.color }} />
              <span>{slice.label}</span>
              <strong>{format(slice.value)}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function WeekBarChart({ hub }: { hub: HubSnapshot }) {
  const weeks = hub.weeks.length
    ? hub.weeks
    : Array.from({ length: Math.min(hub.billingWeekCount, 16) }, (_, i) => ({
        week: i + 1,
        invoicedKobo: 0,
        collectedKobo: 0,
      }));
  const max = Math.max(1, ...weeks.map((w) => Math.max(w.invoicedKobo, w.collectedKobo)));
  const shown = weeks.slice(0, 16);
  const group = 28;
  const w = Math.max(320, shown.length * group);
  const h = 160;
  const pad = 18;
  const innerH = h - pad * 2;
  return (
    <div className="ms-fin-plot">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Invoiced and collected by week">
        {shown.map((row, i) => {
          const x = pad + i * group;
          const invH = (row.invoicedKobo / max) * innerH;
          const colH = (row.collectedKobo / max) * innerH;
          return (
            <g key={row.week}>
              <rect x={x} y={pad + innerH - invH} width="9" height={invH} fill="#00203f" rx="2" />
              <rect x={x + 11} y={pad + innerH - colH} width="9" height={colH} fill="#007ea7" rx="2" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function FinanceDashboard({
  hub,
  busy,
  canRemind = true,
  onRemind,
  onOpenLedger,
  filters,
}: {
  hub: HubSnapshot;
  busy: boolean;
  canRemind?: boolean;
  onRemind: () => void;
  onOpenLedger: () => void;
  filters?: ReactNode;
}) {
  const [cardLabel, setCardLabel] = useState('Coming soon');
  const [cardConnected, setCardConnected] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await browserApi('/school/payment-setup', { method: 'GET', csrf: false });
      if (!res.ok || cancelled) return;
      const body = (await res.json()) as {
        setup?: {
          acceptOnlinePayments?: boolean;
          onlinePaymentsLabel?: string;
          connectionLabel?: string;
          gatewayStatus?: string;
        };
      };
      if (cancelled || !body.setup) return;
      const online = Boolean(body.setup.acceptOnlinePayments);
      setCardConnected(online);
      if (online) {
        setCardLabel(body.setup.onlinePaymentsLabel || 'Online checkout enabled');
      } else if (body.setup.gatewayStatus === 'not_configured') {
        setCardLabel(body.setup.onlinePaymentsLabel || 'Coming soon');
      } else {
        setCardLabel(body.setup.connectionLabel || 'Card payments not set up');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const recoveredPct =
    hub.invoicedKobo <= 0 ? 0 : Math.min(100, Math.round((hub.collectedKobo / hub.invoicedKobo) * 100));
  const collectedShare =
    hub.invoicedKobo <= 0 ? 0 : Math.round((hub.collectedKobo / hub.invoicedKobo) * 100);
  const paidInvoicePct =
    hub.invoiceCount <= 0
      ? 0
      : Math.round(((hub.invoiceCount - hub.unpaidInvoiceCount) / hub.invoiceCount) * 100);
  const expenseCoverPct =
    hub.collectedKobo <= 0 ? 0 : Math.min(100, Math.round((hub.expensesKobo / hub.collectedKobo) * 100));
  const cashTotal = Math.max(0, hub.collectedKobo) + Math.max(0, hub.expensesKobo);

  return (
    <div className="ms-fin">
      <p className="ms-fin-kicker">
        Bursary terminal
        <span className={`ms-fin-kicker-dot${cardConnected ? ' is-connected' : ''}`} aria-hidden="true" />
        <Link href="/app/payments" className="ms-fin-kicker-link">
          {cardLabel}
        </Link>
      </p>
      <div className="ms-fin-rate-head">
        <h2 className="ms-fin-title">Accounts analytics</h2>
        <div className="ms-fin-rate-actions">
          <button
            type="button"
            className="ms-fin-remind"
            onClick={onRemind}
            disabled={busy || !canRemind}
            title={!canRemind ? 'Select an academic year and term first' : undefined}
          >
            <BellIcon />
            Batch reminders
          </button>
          <button type="button" className="ms-fin-ledger-link" onClick={onOpenLedger}>
            Detailed ledger view →
          </button>
        </div>
      </div>
      {filters ? <div className="ms-fin-filters">{filters}</div> : null}
      <p className="ms-fin-caption">
        Charts use posted invoices and recorded collections for {hub.termName || 'this term'} — Week{' '}
        {hub.billingWeek} of {hub.billingWeekCount}. They are not a bank statement.
      </p>

      <section className="ms-fin-gauges" aria-label="Key indicators">
        <Gauge percent={hub.collectionRatePercent} label="Collection rate" note={`${nairaLabel(hub.collectedKobo)} recovered`} />
        <Gauge percent={paidInvoicePct} label="Invoices settled" note={`${hub.invoiceCount - hub.unpaidInvoiceCount} of ${hub.invoiceCount} paid`} />
        <Gauge percent={expenseCoverPct} label="Expenses vs collected" note={`${nairaLabel(hub.expensesKobo)} recorded costs`} />
        <Gauge
          percent={hub.invoiceCount <= 0 ? 0 : Math.min(100, Math.round((hub.debtorCount / hub.invoiceCount) * 100))}
          label="Debtor pressure"
          note={`${hub.debtorCount} student${hub.debtorCount === 1 ? '' : 's'} with arrears`}
        />
      </section>

      <div className="ms-fin-chart-grid">
        <section className="ms-fin-card" aria-label="Receivables mix">
          <h2>Receivables mix</h2>
          <Donut
            centre={`${recoveredPct}%`}
            centreNote="collected"
            slices={[
              { label: 'Collected', value: hub.collectedKobo, color: '#007ea7' },
              { label: 'Outstanding', value: hub.outstandingKobo, color: '#004e89' },
            ]}
            format={nairaLabel}
          />
        </section>
        <section className="ms-fin-card" aria-label="Cash movement mix">
          <h2>Cash movement</h2>
          <Donut
            centre={cashTotal <= 0 ? '0%' : `${Math.round((hub.collectedKobo / cashTotal) * 100)}%`}
            centreNote="share collected"
            slices={[
              { label: 'Collected', value: hub.collectedKobo, color: '#007ea7' },
              { label: 'Expenses', value: hub.expensesKobo, color: '#00203f' },
            ]}
            format={nairaLabel}
          />
        </section>
        <section className="ms-fin-card" aria-label="Invoiced share by class">
          <h2>Invoiced by class</h2>
          <Donut
            centre={`${hub.byClass.length}`}
            centreNote="classes billed"
            slices={hub.byClass.slice(0, 8).map((row, i) => ({
              label: row.className,
              value: row.invoicedKobo,
              color: CLASS_COLORS[i % CLASS_COLORS.length],
            }))}
            format={nairaLabel}
          />
        </section>
        <section className="ms-fin-card" aria-label="Weekly invoiced versus collected">
          <h2>Weekly bars</h2>
          <WeekBarChart hub={hub} />
          <ul className="ms-fin-legend">
            <li>
              <span className="ms-fin-leg ms-fin-leg-inv" /> Invoiced
            </li>
            <li>
              <span className="ms-fin-leg ms-fin-leg-col" /> Collected
            </li>
          </ul>
        </section>
      </div>

      <div className="ms-fin-kpis">
        <Kpi
          label="Total invoiced"
          value={nairaLabel(hub.invoicedKobo)}
          note="Issued, non-cancelled invoices"
          icon="doc"
        />
        <Kpi
          label="Total collected"
          value={nairaLabel(hub.collectedKobo)}
          note={`${collectedShare}% of invoiced`}
          icon="wallet"
        />
        <Kpi
          label="Outstanding balance"
          value={nairaLabel(hub.outstandingKobo)}
          note={`${hub.unpaidInvoiceCount} unpaid invoice${hub.unpaidInvoiceCount === 1 ? '' : 's'}`}
          icon="warn"
        />
        <Kpi
          label="Debtor count"
          value={String(hub.debtorCount)}
          note="One per student, per term"
          icon="people"
        />
        <Kpi
          label="Total expenses"
          value={nairaLabel(hub.expensesKobo)}
          note="Recorded within this term's dates"
          icon="cash"
        />
        <Kpi
          label="Net position"
          value={nairaLabel(hub.netPositionKobo)}
          note="Collected minus expenses"
          icon="scale"
          emphasis={hub.netPositionKobo >= 0}
        />
      </div>

      <RevenueTrajectoryPanel hub={hub} />

      <section className="ms-fin-card" aria-label="Collection by class level">
        <h2>Collection by class level</h2>
        {hub.byClass.length === 0 ? (
          <p className="ms-fin-empty">No invoices issued this term yet.</p>
        ) : (
          <div className="ms-led-chart" role="img" aria-label="Collected versus invoiced by class">
            {hub.byClass.map((c) => {
              const max = Math.max(1, ...hub.byClass.map((x) => x.invoicedKobo));
              const invPct = Math.round((c.invoicedKobo / max) * 100);
              const colPct = Math.round((c.collectedKobo / max) * 100);
              return (
                <div key={c.className} className="ms-led-chart-row">
                  <span>{c.className}</span>
                  <div className="ms-led-chart-track">
                    <div className="ms-led-chart-invoiced" style={{ width: `${invPct}%` }} />
                    <div className="ms-led-chart-collected" style={{ width: `${colPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function RevenueTrajectoryPanel({ hub }: { hub: HubSnapshot }) {
  const recoveredPct =
    hub.invoicedKobo <= 0 ? 0 : Math.min(100, Math.round((hub.collectedKobo / hub.invoicedKobo) * 100));
  return (
    <section className="ms-fin-card" aria-label="Revenue trajectory">
      <h2>Revenue trajectory</h2>
      <div className="ms-fin-traj-split">
        <Donut
          stacked
          centre={`${recoveredPct}%`}
          centreNote="collected"
          slices={[
            { label: 'Collected', value: hub.collectedKobo, color: '#007ea7' },
            { label: 'Outstanding', value: hub.outstandingKobo, color: '#004e89' },
          ]}
          format={nairaLabel}
        />
        <div>
          <ul className="ms-fin-legend">
            <li>
              <span className="ms-fin-leg ms-fin-leg-inv" /> Invoiced
            </li>
            <li>
              <span className="ms-fin-leg ms-fin-leg-col" /> Collected
            </li>
            <li>
              <span className="ms-fin-leg ms-fin-leg-none" /> Later weeks
            </li>
          </ul>
          <TrajectoryChart hub={hub} />
        </div>
      </div>
      <p className="ms-fin-caption">
        Cumulative across {hub.billingWeekCount} week(s) of {hub.termName || 'this term'}. Totals match
        posted invoices: {nairaLabel(hub.collectedKobo)} collected of {nairaLabel(hub.invoicedKobo)}{' '}
        invoiced.
      </p>
    </section>
  );
}

function Kpi({
  label,
  value,
  note,
  icon,
  emphasis,
}: {
  label: string;
  value: string;
  note: string;
  icon: 'doc' | 'wallet' | 'warn' | 'people' | 'cash' | 'scale';
  emphasis?: boolean;
}) {
  return (
    <article className="ms-fin-kpi">
      <span className="ms-fin-kpi-ico" aria-hidden="true">
        {icon === 'doc' ? <DocIcon /> : null}
        {icon === 'wallet' ? <WalletIcon /> : null}
        {icon === 'warn' ? <WarnIcon /> : null}
        {icon === 'people' ? <PeopleIcon /> : null}
        {icon === 'cash' ? <CashIcon /> : null}
        {icon === 'scale' ? <ScaleIcon /> : null}
      </span>
      <p className="ms-fin-kpi-label">{label}</p>
      <p className={`ms-fin-kpi-value${emphasis ? ' ms-fin-kpi-ok' : ''}`}>{value}</p>
      <p className="ms-fin-kpi-note">{note}</p>
    </article>
  );
}

function TrajectoryChart({ hub }: { hub: HubSnapshot }) {
  const weeks = hub.weeks.length
    ? hub.weeks
    : Array.from({ length: hub.billingWeekCount }, (_, i) => ({
        week: i + 1,
        invoicedKobo: 0,
        collectedKobo: 0,
      }));
  const max = Math.max(1, ...weeks.map((w) => Math.max(w.invoicedKobo, w.collectedKobo)));
  const w = 640;
  const h = 188;
  const padX = 12;
  const padTop = 10;
  const padBottom = 28;
  const innerW = w - padX * 2;
  const innerH = h - padTop - padBottom;
  const series = (key: 'invoicedKobo' | 'collectedKobo') =>
    weeks.map((row, i) => {
      const x = padX + (weeks.length <= 1 ? 0 : (i / (weeks.length - 1)) * innerW);
      const y = padTop + innerH - (row[key] / max) * innerH;
      return { x, y };
    });
  const invoiced = series('invoicedKobo');
  const collected = series('collectedKobo');
  const poly = (pts: Array<{ x: number; y: number }>) => pts.map((p) => `${p.x},${p.y}`).join(' ');
  const area = (pts: Array<{ x: number; y: number }>) => {
    if (pts.length === 0) return '';
    const base = padTop + innerH;
    return `${pts[0].x},${base} ${poly(pts)} ${pts[pts.length - 1].x},${base}`;
  };
  const futureStart = hub.billingWeek / Math.max(1, hub.billingWeekCount);
  const hasSeries = hub.invoicedKobo > 0;
  return (
    <div className="ms-fin-plot">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Cumulative invoiced and collected by week">
        {hasSeries ? (
          <>
            <polygon fill="#00203f" fillOpacity="0.08" points={area(invoiced)} />
            <polygon fill="#007ea7" fillOpacity="0.16" points={area(collected)} />
            <polyline fill="none" stroke="#00203f" strokeWidth="2.4" points={poly(invoiced)} />
            <polyline fill="none" stroke="#007ea7" strokeWidth="2.4" points={poly(collected)} />
          </>
        ) : (
          <line
            x1={padX}
            x2={padX + innerW * futureStart}
            y1={padTop + innerH}
            y2={padTop + innerH}
            stroke="#007ea7"
            strokeWidth="2"
          />
        )}
        <rect
          x={padX + innerW * futureStart}
          y={padTop}
          width={innerW * (1 - futureStart)}
          height={innerH}
          fill="#eef2f1"
        />
        <text x={padX} y={h - 8} className="ms-fin-plot-axis">
          Week 1
        </text>
        <text x={w - padX} y={h - 8} textAnchor="end" className="ms-fin-plot-axis">
          Week {hub.billingWeekCount}
        </text>
      </svg>
    </div>
  );
}

function BellIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.5a3.5 3.5 0 0 1 3.5 3.5c0 3 1 4 1.5 4.5H3C3.5 10 4.5 9 4.5 6A3.5 3.5 0 0 1 8 2.5ZM6.5 13a1.5 1.5 0 0 0 3 0"
        stroke="currentColor"
        strokeWidth="1.3"
      />
    </svg>
  );
}
function DocIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <path d="M5 3h6l3 3v9H5V3Z" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
function WalletIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <rect x="3" y="5" width="12" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="12" cy="9.5" r="1" fill="currentColor" />
    </svg>
  );
}
function WarnIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <path d="M9 3.5 15.5 15h-13L9 3.5Z" stroke="currentColor" strokeWidth="1.3" />
      <path d="M9 8v3.2M9 13.2h.01" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
function PeopleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <circle cx="7" cy="7" r="2.2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M3.5 14c.4-2.2 1.8-3.3 3.5-3.3S10.1 11.8 10.5 14" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="12.2" cy="7.2" r="1.7" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
function CashIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <rect x="3" y="5" width="12" height="8" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="9" cy="9" r="1.6" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
function ScaleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
      <path d="M9 3.5v11M4 14.5h10M4.5 7.5 9 5.5l4.5 2" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
