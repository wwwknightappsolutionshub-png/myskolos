'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';

type Flag = {
  id: string;
  code: string;
  label: string;
  description: string;
  defaultEnabled: boolean;
  rolloutStatus: string;
  updatedAt: string;
};

type Override = {
  id: string;
  tenantId: string;
  flagCode: string;
  enabled: boolean;
  notes: string;
  updatedAt: string;
};

export function FeatureFlagsPanel() {
  const [flags, setFlags] = useState<Flag[]>([]);
  const [overrides, setOverrides] = useState<Override[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [f, o] = await Promise.all([
        ccGet<{ flags: Flag[] }>('/feature-flags'),
        ccGet<{ overrides: Override[] }>('/feature-flags/overrides'),
      ]);
      setFlags(f.flags);
      setOverrides(o.overrides);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load flags');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(fd: FormData) {
    setError(null);
    try {
      await ccPost('/feature-flags', {
        code: fd.get('code'),
        label: fd.get('label'),
        description: fd.get('description'),
        defaultEnabled: fd.get('defaultEnabled') === 'on',
        rolloutStatus: fd.get('rolloutStatus'),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  }

  async function onOverride(fd: FormData) {
    setError(null);
    try {
      await ccPost('/feature-flags/overrides', {
        tenantId: fd.get('tenantId'),
        flagCode: fd.get('flagCode'),
        enabled: fd.get('enabled') === 'on',
        notes: fd.get('notes'),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Override failed');
    }
  }

  if (loading && !flags.length) {
    return <p className="ms-cc-freshness">Loading feature flags…</p>;
  }

  return (
    <div className="ms-flags-panel">
      {error ? (
        <Alert tone="danger">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="flags-list-heading">
        <header className="ms-an-card-head">
          <h2 id="flags-list-heading">Registered flags</h2>
        </header>
        <p className="ms-desk-note">
          Runtime enforcement is wired for broadcasts, usage rollups, and the MRR dashboard. Other
          codes are catalogued for rollout planning.
        </p>
        <table className="ms-cc-table">
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Label</th>
              <th scope="col">Default</th>
              <th scope="col">Rollout</th>
            </tr>
          </thead>
          <tbody>
            {flags.map((f) => (
              <tr key={f.id}>
                <td>
                  <code>{f.code}</code>
                </td>
                <td>
                  {f.label}
                  {f.description ? (
                    <span className="ms-cc-freshness"> · {f.description}</span>
                  ) : null}
                </td>
                <td>{f.defaultEnabled ? 'On' : 'Off'}</td>
                <td>{f.rolloutStatus}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="ms-an-card" aria-labelledby="flags-create-heading">
        <header className="ms-an-card-head">
          <h2 id="flags-create-heading">Create or update flag</h2>
        </header>
        <form
          className="ms-hostel-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void onCreate(new FormData(e.currentTarget));
          }}
        >
          <TextField name="code" label="Code (snake_case)" required />
          <TextField name="label" label="Label" required />
          <TextField name="description" label="Description" />
          <label className="ms-field">
            <span>Rollout</span>
            <SelectMenu name="rolloutStatus" defaultValue="lab" className="ms-input" options={[{ value: "off", label: "off" }, { value: "lab", label: "lab" }, { value: "on", label: "on" }]} />
          </label>
          <label className="ms-check">
            <input type="checkbox" name="defaultEnabled" />
            Default enabled when rollout is on
          </label>
          <Button type="submit">Save flag</Button>
        </form>
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="flags-override-heading">
        <header className="ms-an-card-head">
          <h2 id="flags-override-heading">Tenant overrides</h2>
        </header>
        {overrides.length > 0 ? (
          <table className="ms-cc-table">
            <thead>
              <tr>
                <th scope="col">Tenant</th>
                <th scope="col">Flag</th>
                <th scope="col">Enabled</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              {overrides.map((o) => (
                <tr key={o.id}>
                  <td>
                    <code>{o.tenantId.slice(0, 8)}…</code>
                  </td>
                  <td>{o.flagCode}</td>
                  <td>{o.enabled ? 'Yes' : 'No'}</td>
                  <td>{o.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="ms-desk-note">No per-tenant overrides yet.</p>
        )}
        <form
          className="ms-hostel-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void onOverride(new FormData(e.currentTarget));
          }}
        >
          <TextField name="tenantId" label="Tenant UUID" required />
          <TextField name="flagCode" label="Flag code" required />
          <label className="ms-check">
            <input type="checkbox" name="enabled" defaultChecked />
            Enabled for this tenant
          </label>
          <TextField name="notes" label="Notes (audited)" />
          <Button type="submit">Save override</Button>
        </form>
      </section>

      <Button type="button" onClick={() => void load()}>
        Refresh
      </Button>
    </div>
  );
}