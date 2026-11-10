'use client';

import { FormEvent, useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type TermRow = {
  id: string;
  name: string;
  academicYearId: string;
  yearName?: string;
  startsOn: string;
  endsOn: string;
};

type BatchRow = {
  id: string;
  academicTermId: string;
  termName: string;
  yearName: string;
  quantity: number;
  usesPerPin: number;
  activeCount: number;
  voidedCount: number;
  createdAt: string;
};

type GeneratedPin = { serial: string; pinCode: string };

type SaleRow = {
  id: string;
  studentName: string;
  admissionNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  quantity: number;
  unitPriceKobo: number;
  status: string;
  serials: string[];
};

export function ResultCheckerClient({
  isAdmin,
  canSell,
  terms,
  initialBatches,
  initialSales,
}: {
  isAdmin: boolean;
  canSell: boolean;
  terms: TermRow[];
  initialBatches: BatchRow[];
  initialSales: SaleRow[];
}) {
  const sortedTerms = useMemo(
    () =>
      [...terms].sort((a, b) => String(b.startsOn).localeCompare(String(a.startsOn))),
    [terms],
  );
  const [termId, setTermId] = useState(sortedTerms[0]?.id ?? '');
  const [quantity, setQuantity] = useState('100');
  const [usesPerPin, setUsesPerPin] = useState('5');
  const [batches, setBatches] = useState(initialBatches);
  const [lastPins, setLastPins] = useState<GeneratedPin[]>([]);
  const [voidSerial, setVoidSerial] = useState('');
  const [checkPin, setCheckPin] = useState('');
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [checkResult, setCheckResult] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sales, setSales] = useState(initialSales);
  const [saleStudent, setSaleStudent] = useState('');
  const [saleQty, setSaleQty] = useState('1');
  const [saleNaira, setSaleNaira] = useState('500.00');

  async function refreshBatches() {
    if (!isAdmin) return;
    const res = await browserApi('/result-pins/batches', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { batches: BatchRow[] };
    setBatches(data.batches);
  }

  async function generate(e: FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/result-pins/batches', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          academicTermId: termId,
          quantity: Number(quantity),
          usesPerPin: Number(usesPerPin),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not generate PINs.');
        return;
      }
      const data = (await res.json()) as { pins: GeneratedPin[]; quantity: number };
      setLastPins(data.pins);
      setMessage(`Generated ${data.quantity} PIN card(s). Print or export the list below.`);
      await refreshBatches();
    } finally {
      setBusy(false);
    }
  }

  async function voidPin(e: FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/result-pins/void', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ serial: voidSerial }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not void PIN.');
        return;
      }
      const data = (await res.json()) as { alreadyVoided?: boolean };
      setMessage(data.alreadyVoided ? 'PIN was already voided.' : 'PIN voided.');
      setVoidSerial('');
      await refreshBatches();
    } finally {
      setBusy(false);
    }
  }

  async function check(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    setCheckResult(null);
    try {
      const res = await browserApi('/result-checker/check', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ pinCode: checkPin, admissionNumber }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Result check failed.');
        return;
      }
      const data = await res.json();
      setCheckResult(data);
      setMessage('Result loaded. One PIN use was consumed.');
    } finally {
      setBusy(false);
    }
  }

  function printPins() {
    window.print();
  }

  function nairaToKobo(raw: string): number | null {
    if (!/^\d+(\.\d{1,2})?$/.test(raw.trim())) return null;
    const [whole, frac = ''] = raw.trim().split('.');
    return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  }

  async function refreshSales() {
    if (!canSell) return;
    const res = await browserApi('/result-pin-sales', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { sales: SaleRow[] };
    setSales(data.sales);
  }

  async function createSale(e: FormEvent) {
    e.preventDefault();
    if (!canSell) return;
    const unitPriceKobo = nairaToKobo(saleNaira);
    if (unitPriceKobo == null || unitPriceKobo <= 0) {
      setError('PIN price must be a positive NGN amount.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/result-pin-sales', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          studentId: saleStudent,
          academicTermId: termId,
          quantity: Number(saleQty),
          unitPriceKobo,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
        setError(body?.message ?? body?.code ?? 'Could not create PIN sale.');
        return;
      }
      setMessage('PIN invoice created. Record the payment, then issue serials.');
      setSaleStudent('');
      await refreshSales();
    } finally {
      setBusy(false);
    }
  }

  async function issueSale(saleId: string) {
    if (!canSell) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/result-pin-sales/${saleId}/issue`, { method: 'POST', csrf: true });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
        setError(body?.message ?? body?.code ?? 'Could not issue PIN serials.');
        return;
      }
      setMessage('PIN serials issued. PIN codes stay hidden after generate.');
      await refreshSales();
      await refreshBatches();
    } finally {
      setBusy(false);
    }
  }

  const termLabel = (t: TermRow) =>
    `${t.name}${t.yearName ? ` · ${t.yearName}` : ''}`;

  return (
    <div className="ms-rpins">
      <style>{`
        .ms-rpins { display: grid; gap: 1.25rem; }
        .ms-rpins-grid { display: grid; gap: 0.85rem; }
        .ms-rpins-row { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: end; }
        .ms-rpins-field { display: grid; gap: 0.35rem; min-width: 10rem; }
        .ms-rpins-field label { font-size: 0.85rem; font-weight: 600; }
        .ms-rpins-hint { color: #5b6472; font-size: 0.92rem; margin: 0; }
        .ms-rpins-muted { color: #8a93a0; }
        .ms-rpins table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
        .ms-rpins th, .ms-rpins td { border-bottom: 1px solid var(--ms-line); padding: 0.45rem 0.5rem; text-align: left; }
        .ms-rpins .ms-btn { background: var(--ms-navy); color: #fff; }
        @media print {
          .ms-nav, .ms-session-bar, .ms-dash-actions, .ms-dash-dest, .ms-rpins-noprint { display: none !important; }
        }
      `}</style>

      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      {isAdmin ? (
        <>
          <form className="ms-card ms-rpins-grid" onSubmit={(e) => void generate(e)}>
            <h3 style={{ margin: 0 }}>Generate a batch</h3>
            <div className="ms-rpins-row">
              <div className="ms-rpins-field" style={{ minWidth: '14rem' }}>
                <label htmlFor="pin-term">Term</label>
                <select
                  id="pin-term"
                  className="ms-input"
                  value={termId}
                  onChange={(e) => setTermId(e.target.value)}
                  required
                >
                  {sortedTerms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {termLabel(t)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ms-rpins-field">
                <label htmlFor="pin-qty">How many PINs</label>
                <input
                  id="pin-qty"
                  className="ms-input"
                  type="number"
                  min={1}
                  max={1000}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
              </div>
              <div className="ms-rpins-field">
                <label htmlFor="pin-uses">Uses per PIN</label>
                <input
                  id="pin-uses"
                  className="ms-input"
                  type="number"
                  min={1}
                  max={100}
                  value={usesPerPin}
                  onChange={(e) => setUsesPerPin(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="ms-btn" disabled={busy}>
                Generate PINs
              </button>
            </div>
            <p className="ms-rpins-hint">
              A PIN works only for the term it was made for, and only for the first student it is used
              for. Each check on the result checker uses one; opening it in the portal or app uses one,
              once.
            </p>
          </form>

          <div className="ms-card">
            <h3 style={{ marginTop: 0 }}>Batches</h3>
            {batches.length === 0 ? (
              <p className="ms-rpins-muted">No PINs generated yet.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Term</th>
                    <th>Qty</th>
                    <th>Uses</th>
                    <th>Active</th>
                    <th>Voided</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.id}>
                      <td>
                        {b.termName} · {b.yearName}
                      </td>
                      <td>{b.quantity}</td>
                      <td>{b.usesPerPin}</td>
                      <td>{b.activeCount}</td>
                      <td>{b.voidedCount}</td>
                      <td>{new Date(b.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {lastPins.length > 0 ? (
            <div className="ms-card">
              <div className="ms-rpins-row" style={{ justifyContent: 'space-between' }}>
                <h3 style={{ margin: 0 }}>Latest batch cards</h3>
                <button type="button" className="ms-btn ms-btn-secondary ms-rpins-noprint" onClick={printPins}>
                  Print cards
                </button>
              </div>
              <table style={{ marginTop: '0.75rem' }}>
                <thead>
                  <tr>
                    <th>Serial</th>
                    <th>PIN</th>
                  </tr>
                </thead>
                <tbody>
                  {lastPins.map((p) => (
                    <tr key={p.serial}>
                      <td>{p.serial}</td>
                      <td>
                        <code>{p.pinCode}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <form className="ms-card ms-rpins-grid ms-rpins-noprint" onSubmit={(e) => void voidPin(e)}>
            <h3 style={{ margin: 0 }}>Void one lost or stolen card</h3>
            <p className="ms-rpins-hint">Enter the serial printed on the card, for example B7-0142.</p>
            <div className="ms-rpins-row">
              <div className="ms-rpins-field">
                <label htmlFor="void-serial">Serial</label>
                <input
                  id="void-serial"
                  className="ms-input"
                  value={voidSerial}
                  onChange={(e) => setVoidSerial(e.target.value)}
                  placeholder="B7-0142"
                  required
                />
              </div>
              <button type="submit" className="ms-btn ms-btn-secondary" disabled={busy}>
                Void PIN
              </button>
            </div>
          </form>
        </>
      ) : (
        <Alert>Only school administrators can generate or void Result PINs.</Alert>
      )}

      {canSell ? (
        <form className="ms-card ms-rpins-grid" onSubmit={(e) => void createSale(e)}>
          <h3 style={{ margin: 0 }}>Sell Result PINs (school invoice)</h3>
          <p className="ms-rpins-hint">
            Creates a school-local invoice. Record cash or transfer on the invoice, then issue unused
            serials. PIN codes are not shown again. Not a live Paystack checkout.
          </p>
          <div className="ms-rpins-row">
            <div className="ms-rpins-field" style={{ minWidth: '12rem' }}>
              <label htmlFor="sale-student">Student ID or admission number</label>
              <input
                id="sale-student"
                className="ms-input"
                value={saleStudent}
                onChange={(e) => setSaleStudent(e.target.value)}
                required
              />
            </div>
            <div className="ms-rpins-field">
              <label htmlFor="sale-qty">Quantity</label>
              <input
                id="sale-qty"
                className="ms-input"
                type="number"
                min={1}
                max={200}
                value={saleQty}
                onChange={(e) => setSaleQty(e.target.value)}
                required
              />
            </div>
            <div className="ms-rpins-field">
              <label htmlFor="sale-price">Unit price (NGN)</label>
              <input
                id="sale-price"
                className="ms-input"
                value={saleNaira}
                onChange={(e) => setSaleNaira(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="ms-btn" disabled={busy}>
              Create PIN invoice
            </button>
          </div>
          {sales.length ? (
            <table>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Student</th>
                  <th>Qty</th>
                  <th>Status</th>
                  <th>Serials</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <a href={`/app/fees/invoices/${s.invoiceId}`}>{s.invoiceNumber}</a>
                    </td>
                    <td>
                      {s.studentName} · {s.admissionNumber}
                    </td>
                    <td>{s.quantity}</td>
                    <td>{s.status}</td>
                    <td>{s.serials.join(', ') || '—'}</td>
                    <td>
                      {s.status === 'invoiced' ? (
                        <button
                          type="button"
                          className="ms-btn ms-btn-secondary"
                          disabled={busy}
                          onClick={() => void issueSale(s.id)}
                        >
                          Issue after payment
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="ms-rpins-hint">No PIN sales yet.</p>
          )}
        </form>
      ) : null}

      <form className="ms-card ms-rpins-grid ms-rpins-noprint" onSubmit={(e) => void check(e)}>
        <h3 style={{ margin: 0 }}>Check a result</h3>
        <p className="ms-rpins-hint">
          Enter the PIN from the card and the student admission number. Each successful check uses one
          PIN credit.
        </p>
        <div className="ms-rpins-row">
          <div className="ms-rpins-field">
            <label htmlFor="check-pin">PIN</label>
            <input
              id="check-pin"
              className="ms-input"
              value={checkPin}
              onChange={(e) => setCheckPin(e.target.value)}
              required
            />
          </div>
          <div className="ms-rpins-field" style={{ minWidth: '12rem' }}>
            <label htmlFor="check-adm">Admission number</label>
            <input
              id="check-adm"
              className="ms-input"
              value={admissionNumber}
              onChange={(e) => setAdmissionNumber(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="ms-btn" disabled={busy}>
            Check result
          </button>
        </div>
        {checkResult ? (
          <pre
            style={{
              margin: 0,
              padding: '1rem',
              background: '#f6f3eb',
              borderRadius: 12,
              overflow: 'auto',
              fontSize: '0.85rem',
            }}
          >
            {JSON.stringify(checkResult, null, 2)}
          </pre>
        ) : null}
      </form>
    </div>
  );
}
