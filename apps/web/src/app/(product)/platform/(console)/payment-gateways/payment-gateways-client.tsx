'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { PlatformDeskDisclosure } from '../platform-desk';

const PROVIDERS = ['bachs', 'flutterwave', 'stripe', 'nomba'] as const;

type GatewayRow = {
  id: string;
  provider: string;
  mode: string;
  status: string;
  publicKey: string | null;
  apiSecretConfigured: boolean;
  webhookSecretConfigured: boolean;
  isDefault: boolean;
  lastTestOutcome: string | null;
};

export function PlatformPaymentGatewaysClient() {
  const [rows, setRows] = useState<GatewayRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [provider, setProvider] = useState<(typeof PROVIDERS)[number]>('bachs');
  const [mode, setMode] = useState<'test' | 'live'>('test');
  const [publicKey, setPublicKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');

  const load = useCallback(async () => {
    const res = await browserApi('/platform/payment-gateways', { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Could not load gateways');
      return;
    }
    const data = (await res.json()) as { gateways: GatewayRow[] };
    setRows(data.gateways);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setError(null);
    setNote(null);
    const res = await browserApi('/platform/payment-gateways', {
      method: 'POST',
      body: JSON.stringify({
        provider,
        mode,
        publicKey: publicKey.trim() || null,
        apiSecret: apiSecret.trim() || null,
        webhookSecret: webhookSecret.trim() || null,
      }),
    });
    const data = (await res.json()) as { message?: string; code?: string };
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Save failed');
      return;
    }
    setApiSecret('');
    setWebhookSecret('');
    setNote('Saved. Secrets are encrypted; they are never shown again on GET.');
    await load();
  }

  return (
    <div className="ms-plat-desk-stack">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {note ? <Alert tone="info">{note}</Alert> : null}
      <PlatformDeskDisclosure
        className="ms-plat-disclosure--panel"
        summary="Add or update credentials"
      >
        <p className="ms-plat-infra-detail">
          Separate test and live rows per provider. Compliance statements require counsel review
          before publish.
        </p>
        <div className="ms-plat-form-grid ms-plat-form-grid--actions">
          <label>
            Provider
            <SelectMenu
              value={provider}
              onChange={(v) => setProvider(v as (typeof PROVIDERS)[number])}
              options={PROVIDERS.map((p) => ({ value: p, label: p }))}
            />
          </label>
          <label>
            Mode
            <SelectMenu
              value={mode}
              onChange={(v) => setMode(v as 'test' | 'live')}
              options={[
                { value: 'test', label: 'test' },
                { value: 'live', label: 'live' },
              ]}
            />
          </label>
          <TextField
            id="pg-pk"
            label={
              provider === 'nomba'
                ? 'Nomba parent accountId (header)'
                : provider === 'stripe'
                  ? 'Publishable key pk_… (optional)'
                  : 'Public key (optional)'
            }
            value={publicKey}
            onChange={(e) => setPublicKey(e.target.value)}
            hint={
              provider === 'nomba'
                ? 'UUID from Nomba dashboard. API secret: clientId:clientSecret. Webhook: signature key.'
                : provider === 'stripe'
                  ? 'Optional pk_…. API secret: sk_…. Webhook: whsec_ signing secret.'
                  : provider === 'flutterwave'
                    ? 'Webhook field stores Flutterwave secret hash (verif-hash).'
                    : undefined
            }
          />
          <TextField
            id="pg-secret"
            label="API secret (paste once)"
            type="password"
            autoComplete="off"
            value={apiSecret}
            onChange={(e) => setApiSecret(e.target.value)}
          />
          <TextField
            id="pg-wh"
            label="Webhook signing secret (paste once)"
            type="password"
            autoComplete="off"
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
          />
          <Button type="button" onClick={() => void save()}>
            Save encrypted credentials
          </Button>
        </div>
      </PlatformDeskDisclosure>
      <section className="ms-desk-panel" aria-labelledby="pg-list-heading">
        <header className="ms-desk-panel-head">
          <h2 id="pg-list-heading">Configured gateways</h2>
          <p>Persisted rows — secrets never returned on GET</p>
        </header>
        {rows.length === 0 ? (
          <p className="ms-desk-note">No gateway rows yet.</p>
        ) : (
          <ul className="ms-desk-list">
            {rows.map((g) => (
              <li key={g.id}>
                <strong>{g.provider}</strong> · {g.mode} · {g.status}
                {g.isDefault ? ' · default' : ''} — API {g.apiSecretConfigured ? 'set' : 'missing'},
                webhook {g.webhookSecretConfigured ? 'set' : 'missing'}
                {g.lastTestOutcome ? ` · last test: ${g.lastTestOutcome}` : ''}
                <div className="ms-desk-inline-actions">
                  {!g.isDefault ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        void (async () => {
                          const res = await browserApi('/platform/payment-gateways/set-default', {
                            method: 'POST',
                            body: JSON.stringify({ gatewayId: g.id }),
                          });
                          if (res.ok) await load();
                        })();
                      }}
                    >
                      Set default
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      void (async () => {
                        const res = await browserApi('/platform/payment-gateways/test-connection', {
                          method: 'POST',
                          body: JSON.stringify({ gatewayId: g.id }),
                        });
                        const data = (await res.json()) as { detail?: string };
                        setNote(data.detail ?? 'Test finished');
                        await load();
                      })();
                    }}
                  >
                    Test connection
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}