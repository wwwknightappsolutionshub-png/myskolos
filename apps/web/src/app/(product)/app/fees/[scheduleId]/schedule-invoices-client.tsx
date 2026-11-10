'use client';

import Link from 'next/link';
import { Alert } from '@myskolos/ui';

type Invoice = {
  id: string;
  invoiceNumber: string;
  givenName: string;
  familyName: string;
  totalKobo: number;
  outstandingKobo: number;
  settlement: string;
  status: string;
};

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}₦${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, '0')}`;
}

function invoicePill(inv: Invoice): { label: string; className: string } {
  if (inv.status === 'voided') return { label: 'Voided', className: 'ms-inv-pill ms-inv-pill-void' };
  if (inv.settlement === 'paid') return { label: 'Settled', className: 'ms-inv-pill ms-inv-pill-settled' };
  if (inv.settlement === 'partial') {
    return { label: 'Partial', className: 'ms-inv-pill ms-inv-pill-partial' };
  }
  return { label: 'Open', className: 'ms-inv-pill ms-inv-pill-open' };
}

export function ScheduleInvoicesClient({
  schedule,
  invoices,
}: {
  schedule: { name: string; className: string; termName: string; status: string };
  invoices: Invoice[];
}) {
  const billed = invoices.reduce((sum, inv) => sum + Number(inv.totalKobo ?? 0), 0);
  const outstanding = invoices.reduce((sum, inv) => sum + Number(inv.outstandingKobo ?? 0), 0);
  const openCount = invoices.filter(
    (inv) => inv.status !== 'voided' && Number(inv.outstandingKobo ?? 0) > 0,
  ).length;

  return (
    <div className="ms-led ms-inv ms-inv-schedule">
      <p className="ms-inv-back">
        <Link href="/app/fees">Back to fees</Link>
      </p>
      <header className="ms-inv-detail-head">
        <div>
          <p className="ms-led-meta">Fee schedule</p>
          <h2>{schedule.name}</h2>
          <p className="ms-led-meta">
            {schedule.className} · {schedule.termName} · {schedule.status}
          </p>
        </div>
      </header>

      <div className="ms-inv-kpis" aria-label="Schedule invoice summary">
        <article>
          <p>Issued</p>
          <strong>{invoices.length}</strong>
          <span>{openCount} still open</span>
        </article>
        <article>
          <p>Billed</p>
          <strong>{nairaLabel(billed)}</strong>
          <span>Issued invoice totals</span>
        </article>
        <article>
          <p>Outstanding</p>
          <strong>{nairaLabel(outstanding)}</strong>
          <span>Unallocated on this schedule</span>
        </article>
      </div>

      <section className="ms-led-board" aria-labelledby="sched-inv-heading">
        <div className="ms-led-board-head">
          <div>
            <h2 id="sched-inv-heading">Issued invoices</h2>
            <p className="ms-led-meta">Open a row to record settlement or view lines.</p>
          </div>
        </div>
        {invoices.length === 0 ? (
          <Alert tone="info">No invoices issued for this schedule yet.</Alert>
        ) : (
          <div className="ms-led-table-wrap">
            <table className="ms-led-table">
              <thead>
                <tr>
                  <th scope="col">Invoice</th>
                  <th scope="col">Student</th>
                  <th scope="col">Billed</th>
                  <th scope="col">Outstanding</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => {
                  const pill = invoicePill(inv);
                  return (
                    <tr key={inv.id}>
                      <td>
                        <Link className="ms-led-title-link" href={`/app/fees/invoices/${inv.id}`}>
                          {inv.invoiceNumber}
                        </Link>
                      </td>
                      <td>
                        <div className="ms-led-strong">
                          {inv.familyName}, {inv.givenName}
                        </div>
                      </td>
                      <td className="ms-inv-amt">{nairaLabel(inv.totalKobo)}</td>
                      <td className="ms-inv-amt">{nairaLabel(inv.outstandingKobo)}</td>
                      <td>
                        <span className={pill.className}>{pill.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
