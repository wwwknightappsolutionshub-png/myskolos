'use client';

import { useState } from 'react';
import { browserApi } from '@/lib/browser-api';
import { Alert } from '@myskolos/ui';

const OPTIONS = [
  { id: 'bursar', label: 'Bursar' },
  { id: 'accounts', label: 'Accounts / finance staff' },
  { id: 'school_admin', label: 'School administrator' },
] as const;

type Props = {
  initialRoles: string[];
};

export function FeeAccessClient({ initialRoles }: Props) {
  const [roles, setRoles] = useState<string[]>(initialRoles);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggle(id: string) {
    setRoles((prev) => (prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]));
  }

  async function save() {
    setBusy(true);
    setMessage(null);
    setError(null);
    const res = await browserApi('/school/control-centre', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ feePaymentRecordRoles: roles }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? `Save failed (${res.status})`);
      return;
    }
    const body = (await res.json()) as { settings?: { feePaymentRecordRoles?: string[] } };
    if (body.settings?.feePaymentRecordRoles) {
      setRoles(body.settings.feePaymentRecordRoles);
    }
    setMessage('Fee recording permissions updated.');
  }

  return (
    <div className="ms-ctrl-stack">
      <p>
        Creating invoices stays with <strong>bursar</strong> only.
        Choose which roles may <strong>record manual payments</strong> (cash, bank, POS). Voiding
        unpaid invoices stays with <strong>school_admin</strong>.
      </p>
      <fieldset className="ms-ctrl-fieldset">
        <legend>Who may record fee payments</legend>
        {OPTIONS.map((opt) => (
          <label key={opt.id} className="ms-ctrl-check">
            <input
              type="checkbox"
              checked={roles.includes(opt.id)}
              onChange={() => toggle(opt.id)}
              disabled={busy}
            />
            {opt.label}
          </label>
        ))}
      </fieldset>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}
      <button type="button" className="ms-led-primary" onClick={save} disabled={busy || roles.length < 1}>
        {busy ? 'Saving…' : 'Save fee recording roles'}
      </button>
    </div>
  );
}