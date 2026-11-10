'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Item = {
  code: string;
  description: string;
  quantity: number;
  unitPriceKobo: number;
  lineTotalKobo: number;
};
type Schedule = {
  id: string;
  name: string;
  status: string;
  className: string;
  termName: string;
  yearName: string;
  dueOn: string;
  items: Item[];
};

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}NGN ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

function nairaToKobo(raw: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(raw.trim())) return null;
  const [whole, frac = ''] = raw.trim().split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

export function FeesClient({
  schedules: initial,
  years,
  terms,
  classes,
}: {
  schedules: Schedule[];
  years: Array<{ id: string; name: string }>;
  terms: Array<{ id: string; name: string; academicYearId: string }>;
  classes: Array<{ id: string; name: string; academicYearId: string }>;
}) {
  const [schedules, setSchedules] = useState(initial);
  const [yearId, setYearId] = useState('');
  const matchingTerms = useMemo(
    () => terms.filter((t) => t.academicYearId === yearId),
    [terms, yearId],
  );
  const matchingClasses = useMemo(
    () => classes.filter((c) => c.academicYearId === yearId),
    [classes, yearId],
  );
  const [termId, setTermId] = useState('');
  const [classId, setClassId] = useState('');
  useEffect(() => {
    if (!yearId) {
      setTermId('');
      setClassId('');
      return;
    }
    if (termId && !matchingTerms.some((t) => t.id === termId)) setTermId('');
    if (classId && !matchingClasses.some((c) => c.id === classId)) setClassId('');
  }, [yearId, matchingTerms, matchingClasses, termId, classId]);
  const [name, setName] = useState('Term fees');
  const [dueOn, setDueOn] = useState('2026-10-31');
  const [code, setCode] = useState('TUITION');
  const [description, setDescription] = useState('Tuition');
  const [naira, setNaira] = useState('150000.00');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [discountStudentId, setDiscountStudentId] = useState('');
  const [discountKind, setDiscountKind] = useState<'' | 'fixed' | 'percent'>('');
  const [discountValue, setDiscountValue] = useState('10');
  const [discountReason, setDiscountReason] = useState('Authorized fee reduction');

  async function refresh() {
    const res = await browserApi('/fees/schedules', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { schedules: Schedule[] };
    setSchedules(data.schedules);
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    const unitPriceKobo = nairaToKobo(naira);
    if (unitPriceKobo == null) {
      setError('Amount must be NGN with at most two decimal places.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/fees/schedules', {
        method: 'POST',
        body: JSON.stringify({
          name,
          academicYearId: yearId,
          academicTermId: termId,
          classGroupId: classId,
          dueOn,
          items: [{ code, description, quantity: 1, unitPriceKobo }],
        }),
      });
      if (!res.ok) {
        setError('Fee schedule was not created.');
        return;
      }
      setMessage('Fee schedule saved as draft.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function activate(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/fees/schedules/${id}/activate`, {
        method: 'POST',
        body: '{}',
      });
      if (!res.ok) {
        setError('Schedule was not activated.');
        return;
      }
      setMessage('Schedule is now active.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function generate(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const body: Record<string, unknown> = { feeScheduleId: id };
      if (discountStudentId.trim()) {
        const reason = discountReason.trim();
        if (reason.length < 3) {
          setError('Discount reason is required when targeting a student.');
          setBusy(false);
          return;
        }
        if (discountKind !== 'percent' && discountKind !== 'fixed') {
          setError('Select a discount kind.');
          setBusy(false);
          return;
        }
        let value: number;
        if (discountKind === 'percent') {
          value = Number(discountValue);
          if (!Number.isInteger(value) || value < 1 || value > 100) {
            setError('Percent discount must be an integer 1–100.');
            setBusy(false);
            return;
          }
        } else {
          const kobo = nairaToKobo(discountValue);
          if (kobo == null || kobo <= 0) {
            setError('Fixed discount must be a positive NGN amount.');
            setBusy(false);
            return;
          }
          value = kobo;
        }
        body.studentIds = [discountStudentId.trim()];
        body.discounts = [
          {
            studentId: discountStudentId.trim(),
            kind: discountKind,
            value,
            reason,
          },
        ];
      }
      const res = await browserApi('/fees/invoices', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError('Invoices were not generated. Check discount target and amounts.');
        return;
      }
      const data = (await res.json()) as { invoices: Array<{ id: string }>; outcomes: unknown[] };
      setMessage(
        discountStudentId.trim()
          ? `Issued ${data.invoices.length} invoice(s) with frozen discount.`
          : `Issued ${data.invoices.length} invoice(s). Duplicates were skipped.`,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <form onSubmit={create} style={{ display: 'grid', gap: '0.75rem', maxWidth: 480 }}>
        <h2 style={{ margin: 0, color: 'var(--ms-navy)' }}>New fee schedule</h2>
        <label className="ms-label" htmlFor="fee-year">
          Academic year
        </label>
        <select
          id="fee-year"
          className="ms-input"
          value={yearId}
          onChange={(e) => setYearId(e.target.value)}
        >
          <option value="">Select One</option>
          {years.map((y) => (
            <option key={y.id} value={y.id}>
              {y.name}
            </option>
          ))}
        </select>
        <label className="ms-label" htmlFor="fee-term">
          Term
        </label>
        <select
          id="fee-term"
          className="ms-input"
          value={termId}
          onChange={(e) => setTermId(e.target.value)}
        >
          <option value="">Select One</option>
          {matchingTerms.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <label className="ms-label" htmlFor="fee-class">
          Class
        </label>
        <select
          id="fee-class"
          className="ms-input"
          value={classId}
          onChange={(e) => setClassId(e.target.value)}
        >
          <option value="">Select One</option>
          {matchingClasses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <TextField
          id="fee-name"
          label="Schedule name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Term 1 fees"
          hint="Draft schedule label (1?160 characters)."
          maxLength={160}
        />
        <TextField
          id="fee-due"
          label="Due on"
          type="date"
          value={dueOn}
          onChange={(e) => setDueOn(e.target.value)}
          hint="Invoice due date (YYYY-MM-DD)."
        />
        <TextField
          id="fee-code"
          label="Item code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="TUITION"
          autoCapitalize="characters"
          hint="Short line-item code (1?40 characters), e.g. TUITION or BUS."
          maxLength={40}
        />
        <TextField
          id="fee-desc"
          label="Item description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Tuition"
          hint="Line description shown on invoices (1?200 characters)."
          maxLength={200}
        />
        <TextField
          id="fee-amount"
          label="Unit price (NGN)"
          value={naira}
          onChange={(e) => setNaira(e.target.value)}
          placeholder="150000.00"
          hint="Amount in Naira with up to two decimals (stored as kobo on the API)."
        />
        <Button type="submit" disabled={busy || !yearId || !termId || !classId}>
          {busy ? 'Saving…' : 'Save draft schedule'}
        </Button>
      </form>

      <section className="ms-card" aria-labelledby="fee-discount-heading">
        <h2 id="fee-discount-heading" style={{ color: 'var(--ms-navy)', marginTop: 0 }}>
          Optional discount at invoice issue
        </h2>
        <p style={{ color: 'var(--ms-muted)' }}>
          Leave student ID empty to issue full-price invoices for the class. To apply one discount,
          enter the student UUID, kind and reason, then use Generate on an active schedule.
          Discounts freeze at issue; post-issuance changes are not allowed (void unpaid invoices and
          reissue). No automatic stacking or eligibility rules.
        </p>
        <TextField
          id="fee-discount-student"
          label="Student ID (optional)"
          value={discountStudentId}
          onChange={(e) => setDiscountStudentId(e.target.value)}
          placeholder="00000000-0000-4000-8000-000000000001"
          hint="Student UUID for a single per-student discount at invoice issue (leave empty for class-wide)."
        />
        <label className="ms-label" htmlFor="fee-discount-kind">
          Discount kind
        </label>
        <select
          id="fee-discount-kind"
          className="ms-input"
          value={discountKind}
          onChange={(e) => setDiscountKind(e.target.value as 'fixed' | 'percent')}
          style={{ marginBottom: '1rem' }}
        >
          <option value="">Select One</option>
          <option value="percent">Percent (1–100)</option>
          <option value="fixed">Fixed NGN amount</option>
        </select>
        <TextField
          id="fee-discount-value"
          label={discountKind === 'percent' ? 'Percent' : 'Fixed amount (NGN)'}
          value={discountValue}
          onChange={(e) => setDiscountValue(e.target.value)}
          placeholder={discountKind === 'percent' ? '10' : '5000'}
          hint={
            discountKind === 'percent'
              ? 'Whole percent 1?100 applied at issue.'
              : 'Fixed NGN amount (integer kobo on API after conversion).'
          }
        />
        <TextField
          id="fee-discount-reason"
          label="Discount reason"
          value={discountReason}
          onChange={(e) => setDiscountReason(e.target.value)}
          placeholder="Authorized fee reduction"
          hint="Audit reason (3?500 characters) stored with the discount."
          maxLength={500}
        />
      </section>

      <section>
        <h2 style={{ color: 'var(--ms-navy)' }}>Schedules</h2>
        {schedules.length === 0 ? <p>No fee schedules yet.</p> : null}
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '0.75rem' }}>
          {schedules.map((s) => (
            <li key={s.id} style={{ border: '1px solid var(--ms-border)', padding: '0.75rem' }}>
              <strong>{s.name}</strong> · {s.className} · {s.termName} · {s.status}
              <div>
                {s.items.map((i) => (
                  <div key={i.code}>
                    {i.code}: {nairaLabel(i.lineTotalKobo)}
                  </div>
                ))}
              </div>
              <div
                style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}
              >
                {s.status === 'draft' ? (
                  <Button type="button" disabled={busy} onClick={() => activate(s.id)}>
                    Activate
                  </Button>
                ) : null}
                {s.status === 'active' ? (
                  <Button type="button" disabled={busy} onClick={() => generate(s.id)}>
                    Generate invoices
                  </Button>
                ) : null}
                <Link href={`/app/fees/${s.id}`}>Open schedule</Link>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
