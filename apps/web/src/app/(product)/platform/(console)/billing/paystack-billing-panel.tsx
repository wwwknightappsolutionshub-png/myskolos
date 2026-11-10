'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Settings = {
  adapter?: string;
  secretRefConfigured?: boolean;
  webhookSecretRefConfigured?: boolean;
};

export function PaystackBillingPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [adapter, setAdapter] = useState('outbox');
  const [secretRef, setSecretRef] = useState('env:PAYSTACK_SECRET_KEY');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [subId, setSubId] = useState('');

  useEffect(() => {
    void (async () => {
      const res = await browserApi('/platform/paystack-settings', { method: 'GET', csrf: false });
      if (!res.ok) return;
      const data = (await res.json()) as Settings;
      setSettings(data);
      if (data.adapter) setAdapter(data.adapter);
    })();
  }, []);

  return (
    <section className="ms-desk-panel" aria-labelledby="paystack-billing-heading">
      <div className="ms-desk-panel-head">
        <h2 id="paystack-billing-heading">Paystack (Wave 9)</h2>
        <p className="ms-desk-note">
          Lab <code>outbox</code> or fail-closed <code>live</code> with an env:/file: secret_ref.
          SaaS invoices stay on this control-plane ledger — they are never posted as school fees.
        </p>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {note ? <Alert tone="info">{note}</Alert> : null}
      <p className="ms-desk-note">
        Adapter now: {settings?.adapter ?? 'loading'} · secret_ref configured:{' '}
        {settings?.secretRefConfigured ? 'yes' : 'no'}
      </p>
      <div className="ms-desk-form">
        <label>
          Adapter
          <select value={adapter} onChange={(e) => setAdapter(e.target.value)}>
            <option value="none">none</option>
            <option value="outbox">outbox (lab)</option>
            <option value="live">live (secret_ref required)</option>
          </select>
        </label>
        <TextField
          id="psk-secret-ref"
          label="Secret ref (env: or file: only)"
          value={secretRef}
          onChange={(e) => setSecretRef(e.target.value)}
        />
        <Button
          type="button"
          onClick={() => {
            void (async () => {
              setError(null);
              const res = await browserApi('/platform/paystack-settings', {
                method: 'POST',
                body: JSON.stringify({
                  adapter,
                  secretRef: adapter === 'live' ? secretRef : null,
                  webhookSecretRef: adapter === 'live' ? secretRef : null,
                }),
              });
              const data = (await res.json()) as Settings & { message?: string; code?: string };
              if (!res.ok) {
                setError(data.message ?? data.code ?? 'Could not save Paystack settings');
                return;
              }
              setSettings(data);
              setNote('Settings saved. Live mode does not invent keys.');
            })();
          }}
        >
          Save adapter
        </Button>
      </div>
      <TextField
        id="psk-sub"
        label="Subscription UUID to checkout"
        value={subId}
        onChange={(e) => setSubId(e.target.value)}
      />
      <Button
        type="button"
        disabled={subId.trim().length < 8}
        onClick={() => {
          void (async () => {
            setError(null);
            const res = await browserApi(
              `/platform/cc/subscriptions/${subId.trim()}/paystack-checkout`,
              { method: 'POST' },
            );
            const data = (await res.json()) as { message?: string; note?: string; code?: string };
            if (!res.ok) {
              setError(data.message ?? data.code ?? 'SaaS checkout failed');
              return;
            }
            setNote(data.note ?? 'SaaS Paystack checkout initialized.');
          })();
        }}
      >
        Checkout SaaS invoice
      </Button>
    </section>
  );
}
