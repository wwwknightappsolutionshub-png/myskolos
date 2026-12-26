'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';
import { PlatformDeskDisclosure, PlatformSection, PlatformTableRegion } from '../../platform-desk';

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
    return <p className="ms-ov-quiet">Loading webhook registry…</p>;
  }

  const allowedEventsHint = eventTypes.length > 0 ? eventTypes.join(', ') : 'Loading catalogue…';

  return (
    <div className="ms-webhooks-panel ms-plat-panel-stack">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      <PlatformSection
        id="webhooks-list-heading"
        title="Registered endpoints"
        description="Lab targets only (127.0.0.1, localhost, or *.test.localhost) unless production enables live URLs. Signing secrets are sealed — never shown back."
        actions={
          <Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        }
      >
        <PlatformTableRegion>
          <table className="ms-plat-table">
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
                    <span className="ms-webhooks-ep-label"> · {ep.label}</span>
                  </td>
                  <td className="ms-webhooks-url">{ep.targetUrl}</td>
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
        </PlatformTableRegion>

        <PlatformDeskDisclosure
          className="ms-plat-disclosure--create"
          summary="Create or update endpoint"
        >
          <p className="ms-plat-disclosure-lead">
            Upserts by code. Use space-separated event types from the allowed catalogue below.
          </p>
          <form
            className="ms-plat-form-grid ms-plat-form-grid--stacked ms-plat-form-grid--actions ms-plat-flags-form"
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
              placeholder={eventTypes.join(' ') || 'platform.ping'}
            />
            <TextField name="tenantId" label="Tenant ID (optional scope)" />
            <div className="ms-field">
              <span className="ms-label" id="webhooks-status-label">
                Status
              </span>
              <SelectMenu
                name="status"
                defaultValue="enabled"
                aria-labelledby="webhooks-status-label"
                options={[
                  { value: 'enabled', label: 'Enabled' },
                  { value: 'disabled', label: 'Disabled', disabled: true },
                ]}
              />
            </div>
            <TextField
              name="signingSecret"
              label="Signing secret (optional, stored sealed)"
              type="password"
              autoComplete="off"
            />
            <p className="ms-field-hint ms-webhooks-events-hint">Allowed events: {allowedEventsHint}</p>
            <Button type="submit">Save endpoint</Button>
          </form>
        </PlatformDeskDisclosure>
      </PlatformSection>

      <PlatformSection
        id="webhooks-deliveries-heading"
        title="Recent deliveries"
        description="Last 25 outbox attempts — HTTP status and delivery outcome."
      >
        {deliveries.length === 0 ? (
          <p className="ms-empty ms-flags-empty">No deliveries yet. Run Test ping on an endpoint.</p>
        ) : (
          <PlatformTableRegion>
            <table className="ms-plat-table">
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
          </PlatformTableRegion>
        )}
      </PlatformSection>
    </div>
  );
}