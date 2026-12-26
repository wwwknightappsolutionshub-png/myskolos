'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { PlatformDeskCallout, PlatformSection } from '../platform-desk';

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
    <div className="ms-plat-paystack-stack">
      <PlatformSection
        className="ms-plat-section--nested"
        id="paystack-billing-heading"
        title="Provider settings"
        description="Lab outbox or fail-closed live with env:/file: secret_ref only."
      >
        <PlatformDeskCallout>
          Adapter: <strong>{settings?.adapter ?? '…'}</strong> · secret_ref configured:{' '}
          <strong>{settings?.secretRefConfigured ? 'yes' : 'no'}</strong>
        </PlatformDeskCallout>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {note ? <Alert tone="info">{note}</Alert> : null}
        <div className="ms-plat-form-grid ms-plat-form-grid--stacked ms-plat-paystack-settings">
          <div className="ms-field">
            <span className="ms-label" id="psk-adapter-label">
              Adapter
            </span>
            <SelectMenu
              aria-labelledby="psk-adapter-label"
              value={adapter}
              onChange={setAdapter}
              options={[
                { value: 'none', label: 'none' },
                { value: 'outbox', label: 'outbox (lab)' },
                { value: 'live', label: 'live (secret_ref required)' },
              ]}
            />
          </div>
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
      </PlatformSection>

      <PlatformSection
        className="ms-plat-section--nested"
        title="SaaS checkout"
        description="Initialize Paystack for a control-plane subscription row — not a school fee invoice."
      >
        <form
          className="ms-plat-inline-filter ms-plat-inline-filter--wide"
          onSubmit={(e) => {
            e.preventDefault();
            if (subId.trim().length < 8) return;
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
          <TextField
            id="psk-sub"
            label="Subscription UUID"
            value={subId}
            onChange={(e) => setSubId(e.target.value)}
            placeholder="Paste subscription record UUID"
          />
          <Button type="submit" disabled={subId.trim().length < 8}>
            Checkout SaaS invoice
          </Button>
        </form>
      </PlatformSection>
    </div>
  );
}