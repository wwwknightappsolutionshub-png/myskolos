'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';
import { PlatformDeskDisclosure, PlatformSection, PlatformTableRegion } from '../../platform-desk';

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
    return <p className="ms-ov-quiet">Loading feature flags…</p>;
  }

  return (
    <div className="ms-flags-panel ms-plat-panel-stack">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      <PlatformSection
        id="flags-list-heading"
        title="Registered flags"
        description="Control-plane catalogue — changes are audited. Runtime enforcement applies to broadcasts, usage rollups, and MRR."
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
                      <span className="ms-flags-desc"> · {f.description}</span>
                    ) : null}
                  </td>
                  <td>{f.defaultEnabled ? 'On' : 'Off'}</td>
                  <td>{f.rolloutStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>

        <PlatformDeskDisclosure
          className="ms-plat-disclosure--create"
          summary="Create or update flag"
        >
          <p className="ms-plat-disclosure-lead">
            Upserts by code. Use snake_case identifiers aligned with runtime gates.
          </p>
          <form
            className="ms-plat-form-grid ms-plat-form-grid--stacked ms-plat-form-grid--actions ms-plat-flags-form"
            onSubmit={(e) => {
              e.preventDefault();
              void onCreate(new FormData(e.currentTarget));
            }}
          >
            <TextField name="code" label="Code (snake_case)" required />
            <TextField name="label" label="Label" required />
            <TextField name="description" label="Description" />
            <div className="ms-field">
              <span className="ms-label" id="flags-rollout-label">
                Rollout
              </span>
              <SelectMenu
                name="rolloutStatus"
                defaultValue="lab"
                aria-labelledby="flags-rollout-label"
                options={[
                  { value: 'off', label: 'off' },
                  { value: 'lab', label: 'lab' },
                  { value: 'on', label: 'on' },
                ]}
              />
            </div>
            <label className="ms-check ms-plat-check-row">
              <input type="checkbox" name="defaultEnabled" />
              Default enabled when rollout is on
            </label>
            <Button type="submit">Save flag</Button>
          </form>
        </PlatformDeskDisclosure>
      </PlatformSection>

      <PlatformSection
        id="flags-override-heading"
        title="Tenant overrides"
        description="Per-school exceptions — tenant UUID and flag code required."
      >
        {overrides.length > 0 ? (
          <PlatformTableRegion className="ms-plat-table-region--above-form">
            <table className="ms-plat-table">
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
          </PlatformTableRegion>
        ) : (
          <p className="ms-empty ms-flags-empty">No per-tenant overrides yet.</p>
        )}

        <PlatformDeskDisclosure className="ms-plat-disclosure--create" summary="Add tenant override">
          <p className="ms-plat-disclosure-lead">
            Overrides apply on top of rollout defaults. Notes are stored in the audit trail.
          </p>
          <form
            className="ms-plat-form-grid ms-plat-form-grid--stacked ms-plat-form-grid--actions ms-plat-flags-form"
            onSubmit={(e) => {
              e.preventDefault();
              void onOverride(new FormData(e.currentTarget));
            }}
          >
            <TextField name="tenantId" label="School tenant UUID" required />
            <TextField name="flagCode" label="Flag code" required />
            <label className="ms-check ms-plat-check-row">
              <input type="checkbox" name="enabled" defaultChecked />
              Enabled for this tenant
            </label>
            <TextField name="notes" label="Notes (audited)" />
            <Button type="submit">Save override</Button>
          </form>
        </PlatformDeskDisclosure>
      </PlatformSection>
    </div>
  );
}