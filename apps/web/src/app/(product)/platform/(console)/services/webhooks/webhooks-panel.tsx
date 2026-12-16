'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';

type Endpoint = {
  id: string;
  code: string;
  label: string;
  targetUrl: string;
  eventTypes: string[];
  tenantId: string | null;
  status: 'enabled' | 'disabled';
  signingSecretConfigured: boolean;
  updatedAt: string;
};

type Delivery = {
  id: string;
  endpointId: string;
  eventType: string;
  deliveryStatus: string;
  httpStatus: number | null;
  errorCode: string;
  createdAt: string;
};

export function WebhooksPanel() {
  const [eventTypes, setEventTypes] = useState<string[]>([]);
  const [endpoints, setEndpoints] = useState<Endpoint[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ep, del] = await Promise.all([
        ccGet<{ endpoints: Endpoint[]; eventTypes: string[] }>('/webhooks/endpoints'),
        ccGet<{ deliveries: Delivery[] }>('/webhooks/deliveries'),
      ]);
      setEndpoints(ep.endpoints);
      setEventTypes(ep.eventTypes);
      setDeliveries(del.deliveries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load webhooks');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onUpsert(fd: FormData) {
    setError(null);
    const eventsRaw = String(fd.get('eventTypes') ?? '');
    const eventTypesList = eventsRaw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await ccPost('/webhooks/endpoints', {
        code: fd.get('code'),
        label: fd.get('label'),
        targetUrl: fd.get('targetUrl'),
        eventTypes: eventTypesList,
        tenantId: fd.get('tenantId') || null,
        status: fd.get('status') === 'enabled' ? 'enabled' : 'disabled',
        signingSecret: fd.get('signingSecret') || undefined,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  }

  async function onTest(endpointId: string) {
    setError(null);
    setBusyId(endpointId);
    try {
      await ccPost(`/webhooks/endpoints/${endpointId}/test`, { eventType: 'platform.ping' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test delivery failed');
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !endpoints.length) {
    return <p className="ms-cc-freshness">Loading webhook registry…</p>;
  }

  return (
    <div className="ms-webhooks-panel">
      {error ? (
        <Alert tone="danger">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="webhooks-list-heading">
        <header className="ms-an-card-head">
          <h2 id="webhooks-list-heading">Registered endpoints</h2>
        </header>
        <p className="ms-desk-note">
          Lab targets only (<code>127.0.0.1</code>, <code>localhost</code>, or{' '}
          <code>*.test.localhost</code>) unless production explicitly enables live targets. Secrets
          are stored sealed; the UI never shows them back.
        </p>
        <table className="ms-cc-table">
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Target</th>
              <th scope="col">Events</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {endpoints.map((ep) => (
              <tr key={ep.id}>
                <td>
                  <code>{ep.code}</code>
                  <span className="ms-cc-freshness"> · {ep.label}</span>
                </td>
                <td>{ep.targetUrl}</td>
                <td>{ep.eventTypes.join(', ')}</td>
                <td>
                  {ep.status}
                  {ep.signingSecretConfigured ? ' · secret set' : ''}
                </td>
                <td>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busyId === ep.id}
                    onClick={() => void onTest(ep.id)}
                  >
                    Test ping
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="ms-an-card" aria-labelledby="webhooks-create-heading">
        <header className="ms-an-card-head">
          <h2 id="webhooks-create-heading">Create or update endpoint</h2>
        </header>
        <form
          className="ms-hostel-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void onUpsert(new FormData(e.currentTarget));
          }}
        >
          <TextField name="code" label="Code (snake_case)" required />
          <TextField name="label" label="Label" required />
          <TextField
            name="targetUrl"
            label="Target URL"
            required
            placeholder="http://127.0.0.1:9999/hook"
          />
          <TextField
            name="eventTypes"
            label="Event types (space-separated)"
            required
            placeholder={eventTypes.join(' ')}
          />
          <TextField name="tenantId" label="Tenant ID (optional scope)" />
          <label className="ms-field">
            <span>Status</span>
            <SelectMenu name="status" defaultValue="enabled" className="ms-input" options={[{ value: "enabled", label: "Enabled" }, { value: "disabled", label: "Disabled", disabled: true }]} />
          </label>
          <TextField name="signingSecret" label="Signing secret (optional, stored sealed)" type="password" />
          <p className="ms-cc-freshness">Allowed events: {eventTypes.join(', ')}</p>
          <Button type="submit">Save endpoint</Button>
        </form>
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="webhooks-deliveries-heading">
        <header className="ms-an-card-head">
          <h2 id="webhooks-deliveries-heading">Recent deliveries</h2>
        </header>
        <table className="ms-cc-table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Event</th>
              <th scope="col">Status</th>
              <th scope="col">HTTP</th>
            </tr>
          </thead>
          <tbody>
            {deliveries.slice(0, 25).map((d) => (
              <tr key={d.id}>
                <td>{new Date(d.createdAt).toLocaleString()}</td>
                <td>{d.eventType}</td>
                <td>
                  {d.deliveryStatus}
                  {d.errorCode ? ` (${d.errorCode})` : ''}
                </td>
                <td>{d.httpStatus ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}