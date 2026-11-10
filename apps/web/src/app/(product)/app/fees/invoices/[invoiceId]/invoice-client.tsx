'use client';

import { FormEvent, Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Invoice = {
  id: string;
  invoiceNumber: string;
  studentId: string;
  feeScheduleId: string;
  givenName: string;
  familyName: string;
  admissionNumber: string;
  currency: string;
  dueOn: string;
  grossKobo: number;
  discountKobo: number;
  totalKobo: number;
  allocatedKobo: number;
  refundedKobo: number;
  outstandingKobo: number;
  status: string;
  settlement: string;
  discount: {
    kind: string;
    basisValue: number;
    amountKobo: number;
    reason: string;
  } | null;
  lines: Array<{
    code: string;
    description: string;
    quantity: number;
    unitPriceKobo: number;
    lineTotalKobo: number;
  }>;
};

type Payment = {
  id: string;
  paymentNumber: string;
  amountKobo: number;
  method: string;
  status: string;
  confirmation: string;
  refundedKobo: number;
  refundableKobo: number;
  refunds: Array<{
    id: string;
    refundNumber: string;
    amountKobo: number;
    confirmation: string;
    reason: string;
  }>;
  receipt: { receiptNumber: string } | null;
};

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}₦${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, '0')}`;
}

function nairaToKobo(raw: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(raw.trim())) return null;
  const [whole, frac = ''] = raw.trim().split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

function settlementPill(invoice: Invoice): { label: string; className: string } {
  if (invoice.status === 'voided') return { label: 'Voided', className: 'ms-inv-pill ms-inv-pill-void' };
  if (invoice.settlement === 'paid') return { label: 'Settled', className: 'ms-inv-pill ms-inv-pill-settled' };
  if (invoice.settlement === 'partial') {
    return { label: 'Partial', className: 'ms-inv-pill ms-inv-pill-partial' };
  }
  return { label: 'Open', className: 'ms-inv-pill ms-inv-pill-open' };
}

export function InvoiceClient({ initial }: { initial: Invoice }) {
  const [invoice, setInvoice] = useState(initial);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('');
  const [paidOn, setPaidOn] = useState('2026-10-26');
  const [reference, setReference] = useState('');
  const [refundPaymentId, setRefundPaymentId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  async function reload() {
    const [invRes, payRes] = await Promise.all([
      browserApi(`/fees/invoices/${invoice.id}`, { method: 'GET', csrf: false }),
      browserApi(`/payments?invoiceId=${invoice.id}`, { method: 'GET', csrf: false }),
    ]);
    if (invRes.ok) {
      const data = (await invRes.json()) as { invoice: Invoice };
      setInvoice(data.invoice);
    }
    if (payRes.ok) {
      const data = (await payRes.json()) as { payments: Payment[] };
      setPayments(data.payments);
    }
  }

  useEffect(() => {
    void (async () => {
      const [invRes, payRes] = await Promise.all([
        browserApi(`/fees/invoices/${invoice.id}`, { method: 'GET', csrf: false }),
        browserApi(`/payments?invoiceId=${invoice.id}`, { method: 'GET', csrf: false }),
      ]);
      if (invRes.ok) {
        const data = (await invRes.json()) as { invoice: Invoice };
        setInvoice(data.invoice);
      }
      if (payRes.ok) {
        const data = (await payRes.json()) as { payments: Payment[] };
        setPayments(data.payments);
      }
    })();
  }, [invoice.id]);

  async function pay(e: FormEvent) {
    e.preventDefault();
    const kobo = nairaToKobo(amount);
    if (kobo == null || kobo <= 0) {
      setError('Enter a positive NGN amount with at most two decimal places.');
      return;
    }
    if (!method) {
      setError('Select a payment method.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/payments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: invoice.studentId,
          amountKobo: kobo,
          method,
          paidOn,
          referenceText: reference || null,
          idempotencyKey: `ui-${invoice.id}-${Date.now()}`,
          allocations: [{ invoiceId: invoice.id, amountKobo: kobo }],
        }),
      });
      if (!res.ok) {
        setError('Payment was not recorded.');
        return;
      }
      const data = (await res.json()) as { payment: Payment };
      setMessage(
        `Staff-recorded ${data.payment.method} payment ${data.payment.paymentNumber}. This is not bank confirmation. Receipt ${data.payment.receipt?.receiptNumber ?? ''}.`,
      );
      setAmount('');
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function refund(e: FormEvent) {
    e.preventDefault();
    const kobo = nairaToKobo(refundAmount);
    if (!refundPaymentId) {
      setError('Select a posted payment to refund.');
      return;
    }
    if (kobo == null || kobo <= 0) {
      setError('Enter a positive refund amount in NGN.');
      return;
    }
    if (refundReason.trim().length < 3) {
      setError('Refund reason is required.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/payments/${refundPaymentId}/refunds`, {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: invoice.id,
          amountKobo: kobo,
          reason: refundReason.trim(),
          idempotencyKey: `ui-ref-${refundPaymentId}-${Date.now()}`,
        }),
      });
      if (!res.ok) {
        setError('Refund was not recorded. Check the remaining refundable amount.');
        return;
      }
      const data = (await res.json()) as {
        refund: { refundNumber: string; confirmation: string };
      };
      setMessage(
        `Staff-recorded refund ${data.refund.refundNumber} (${data.refund.confirmation}). This is not bank confirmation of funds returned.`,
      );
      setRefundAmount('');
      setRefundReason('');
      await reload();
    } finally {
      setBusy(false);
    }
  }

  const refundablePayments = payments.filter((p) => p.status === 'posted' && p.refundableKobo > 0);
  const pill = settlementPill(invoice);

  return (
    <div className="ms-led ms-inv ms-inv-detail">
      <p className="ms-inv-back">
        <Link href={`/app/fees/${invoice.feeScheduleId}`}>Back to schedule</Link>
      </p>
      <header className="ms-inv-detail-head">
        <div>
          <p className="ms-led-meta">Invoice</p>
          <h2>{invoice.invoiceNumber}</h2>
          <p className="ms-led-meta">
            {invoice.familyName}, {invoice.givenName}
            {invoice.admissionNumber ? ` · ${invoice.admissionNumber}` : ''} · due {invoice.dueOn}
          </p>
        </div>
        <span className={pill.className}>{pill.label}</span>
      </header>

      <div className="ms-inv-kpis" aria-label="Invoice totals">
        <article>
          <p>Gross</p>
          <strong>{nairaLabel(invoice.grossKobo ?? invoice.totalKobo)}</strong>
          <span>
            {invoice.discountKobo > 0
              ? `Discount ${nairaLabel(invoice.discountKobo)}`
              : 'No discount'}
          </span>
        </article>
        <article>
          <p>Total</p>
          <strong>{nairaLabel(invoice.totalKobo)}</strong>
          <span>Allocated {nairaLabel(invoice.allocatedKobo)}</span>
        </article>
        <article>
          <p>Outstanding</p>
          <strong>{nairaLabel(invoice.outstandingKobo)}</strong>
          <span>
            {invoice.refundedKobo > 0
              ? `Refunded ${nairaLabel(invoice.refundedKobo)}`
              : invoice.settlement}
          </span>
        </article>
      </div>

      {invoice.discount ? (
        <Alert tone="info">
          Discount ({invoice.discount.kind}): {nairaLabel(invoice.discount.amountKobo)} —{' '}
          {invoice.discount.reason}. Frozen at issue; schedule edits do not change this invoice.
        </Alert>
      ) : null}
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <section className="ms-led-board" aria-labelledby="inv-lines-heading">
        <div className="ms-led-board-head">
          <div>
            <h2 id="inv-lines-heading">Line items</h2>
            <p className="ms-led-meta">Frozen at issue. Amounts do not change with later catalog edits.</p>
          </div>
        </div>
        <div className="ms-led-table-wrap ms-inv-lines">
          <table className="ms-led-table">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Qty</th>
                <th scope="col">Unit</th>
                <th scope="col">Line</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line) => (
                <tr key={line.code}>
                  <td>
                    <div className="ms-led-strong">{line.description}</div>
                    <div className="ms-led-meta">{line.code}</div>
                  </td>
                  <td className="ms-led-num">{line.quantity}</td>
                  <td className="ms-inv-amt">{nairaLabel(line.unitPriceKobo)}</td>
                  <td className="ms-inv-amt">{nairaLabel(line.lineTotalKobo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="ms-inv-detail-split">
        <section className="ms-led-dock" data-hydrated={hydrated ? 'true' : 'false'} aria-labelledby="inv-pay-heading">
          <div className="ms-led-dock-head">
            <div>
              <h2 id="inv-pay-heading">Record manual payment</h2>
              <p className="ms-led-meta">
                Staff recording is not proof that a bank or payment provider received the funds.
              </p>
            </div>
          </div>
          {invoice.outstandingKobo > 0 && invoice.status !== 'voided' ? (
            <p>
              <button
                className="ms-led-secondary"
                type="button"
                disabled={busy}
                onClick={() => {
                  void (async () => {
                    setBusy(true);
                    setError(null);
                    const res = await browserApi(`/fees/invoices/${invoice.id}/paystack-checkout`, {
                      method: 'POST',
                    });
                    const data = (await res.json()) as { message?: string; code?: string };
                    setBusy(false);
                    if (!res.ok) {
                      setError(data.message ?? data.code ?? 'Paystack checkout was not started');
                      return;
                    }
                    setMessage(
                      'Paystack checkout initialized (lab outbox or live secret_ref). Settlement posts only after a signed webhook.',
                    );
                  })();
                }}
              >
                Start Paystack checkout
              </button>
            </p>
          ) : null}
          <form className="ms-led-dock-form" onSubmit={pay}>
            <TextField
              id="pay-amount"
              label="Amount (NGN)"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <label className="ms-label" htmlFor="pay-method">
              Method
            </label>
            <select
              id="pay-method"
              className="ms-input"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option value="">Select One</option>
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="pos">POS</option>
              <option value="other">Other</option>
            </select>
            <TextField
              id="pay-date"
              label="Paid on"
              type="date"
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
            />
            <TextField
              id="pay-ref"
              label="Reference (optional)"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
            <button
              className="ms-led-primary"
              type="submit"
              disabled={busy || invoice.status === 'voided' || invoice.outstandingKobo <= 0}
            >
              {busy ? 'Recording…' : 'Record payment'}
            </button>
          </form>
        </section>

        <section className="ms-led-dock" aria-labelledby="inv-refund-heading">
          <div className="ms-led-dock-head">
            <div>
              <h2 id="inv-refund-heading">Record refund</h2>
              <p className="ms-led-meta">
                Partial refunds against a posted payment allocation. Staff-recorded only — not a
                bank-confirmed transfer. Maker-checker remains open (OD-40); school_admin records
                directly.
              </p>
            </div>
          </div>
          <form className="ms-led-dock-form" onSubmit={refund}>
            <label className="ms-label" htmlFor="ref-payment">
              Posted payment
            </label>
            <select
              id="ref-payment"
              className="ms-input"
              value={refundPaymentId}
              onChange={(e) => setRefundPaymentId(e.target.value)}
              disabled={busy || refundablePayments.length === 0}
            >
              <option value="">Select One</option>
              {refundablePayments.length === 0 ? (
                <option value="" disabled>
                  No refundable payments
                </option>
              ) : (
                refundablePayments.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.paymentNumber} · refundable {nairaLabel(p.refundableKobo)}
                  </option>
                ))
              )}
            </select>
            <TextField
              id="ref-amount"
              label="Refund amount (NGN)"
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              disabled={busy || refundablePayments.length === 0}
            />
            <TextField
              id="ref-reason"
              label="Reason"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              disabled={busy || refundablePayments.length === 0}
              required
            />
            <button
              className="ms-led-primary"
              type="submit"
              disabled={busy || refundablePayments.length === 0}
            >
              {busy ? 'Recording…' : 'Record refund'}
            </button>
          </form>
        </section>
      </div>

      <section className="ms-led-board" aria-labelledby="inv-hist-heading">
        <div className="ms-led-board-head">
          <div>
            <h2 id="inv-hist-heading">Payment history</h2>
            <p className="ms-led-meta">Staff-recorded receipts and refunds on this invoice.</p>
          </div>
        </div>
        {payments.length === 0 ? (
          <div className="ms-led-empty">
            <p>No payments recorded</p>
            <span>Record a manual payment when funds are received in school.</span>
          </div>
        ) : (
          <div className="ms-led-table-wrap ms-inv-hist">
            <table className="ms-led-table">
              <thead>
                <tr>
                  <th scope="col">Payment</th>
                  <th scope="col">Method</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col">Receipt</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <Fragment key={p.id}>
                    <tr>
                      <td>
                        <div className="ms-led-strong">{p.paymentNumber}</div>
                        <div className="ms-led-meta">{p.confirmation}</div>
                      </td>
                      <td>{p.method}</td>
                      <td className="ms-inv-amt">{nairaLabel(p.amountKobo)}</td>
                      <td>
                        {p.status}
                        {p.refundedKobo > 0 ? ` · refunded ${nairaLabel(p.refundedKobo)}` : ''}
                      </td>
                      <td>
                        {p.receipt?.receiptNumber && p.status === 'posted' ? (
                          <a href={`/api/v1/payments/${p.id}/receipt.pdf`}>
                            {p.receipt.receiptNumber}
                          </a>
                        ) : (
                          (p.receipt?.receiptNumber ?? '—')
                        )}
                      </td>
                    </tr>
                    {p.refunds?.map((r) => (
                      <tr key={r.id}>
                        <td colSpan={2}>
                          <div className="ms-led-meta">
                            {r.refundNumber} — {r.reason}
                          </div>
                        </td>
                        <td className="ms-inv-amt">{nairaLabel(r.amountKobo)}</td>
                        <td colSpan={2}>{r.confirmation}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
