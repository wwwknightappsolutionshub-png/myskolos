'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';
import {
  PlatformDeskCallout,
  PlatformDeskDisclosure,
  PlatformSection,
  infraStatusClass,
} from '../platform-desk';

type Setting = {
  key: string;
  publicConfig: Record<string, unknown>;
  secretConfigured: boolean;
  status: string;
  statusDetail: string;
  offHostRecoveryVerified: boolean;
  externalDeliveryVerified: boolean;
};

const FORMS: Record<string, { label: string; fields: { name: string; label: string; secret?: boolean }[] }> = {
  hosting: {
    label: 'Hosting',
    fields: [
      { name: 'provider', label: 'Provider' },
      { name: 'region', label: 'Region' },
    ],
  },
  dns: {
    label: 'Domain',
    fields: [{ name: 'primaryDomain', label: 'Primary domain' }],
  },
  backup_destination: {
    label: 'Backup destination',
    fields: [
      { name: 'mode', label: 'Mode (local_rehearsal or https)' },
      { name: 'endpoint', label: 'Path or https endpoint' },
      { name: 'retentionDays', label: 'Retention days' },
      { name: 'secret', label: 'Destination secret', secret: true },
    ],
  },
  secrets_adapter: {
    label: 'Secrets',
    fields: [{ name: 'mode', label: 'Mode (local_sealed or external)' }],
  },
  monitoring: {
    label: 'Alerts',
    fields: [
      { name: 'alertEmail', label: 'Alert email' },
      { name: 'destination', label: 'Destination (unset or central_email)' },
      { name: 'backupAgeHours', label: 'Backup age hours, or empty' },
    ],
  },
  network_egress: {
    label: 'Egress names',
    fields: [{ name: 'allow', label: 'Comma-separated names. No wildcard.' }],
  },
};

function savedSummary(setting: Setting): string {
  const parts = Object.entries(setting.publicConfig)
    .filter(([, value]) => value != null && value !== '')
    .map(([name, value]) => `${name}=${Array.isArray(value) ? value.join(',') : String(value)}`);
  if (parts.length === 0 && !setting.secretConfigured) return 'Nothing saved yet';
  if (parts.length === 0 && setting.secretConfigured) return 'Secret stored (not shown)';
  return parts.join(' · ');
}

function defaultFieldValue(setting: Setting, fieldName: string): string {
  const raw = setting.publicConfig[fieldName];
  if (raw == null) return '';
  if (Array.isArray(raw)) return raw.join(', ');
  return String(raw);
}

export function InfrastructureSettingsPanel() {
  const [settings, setSettings] = useState<Setting[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function reload() {
    setLoading(true);
    const body = await ccGet<{ settings: Setting[] }>('/infrastructure');
    setSettings(body.settings);
    setLoading(false);
  }

  useEffect(() => {
    void reload().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not load settings');
      setLoading(false);
    });
  }, []);

  async function save(key: string, form: HTMLFormElement) {
    const data = new FormData(form);
    const spec = FORMS[key];
    if (!spec) return;
    const publicConfig: Record<string, unknown> = {};
    let secret: string | null = null;
    for (const field of spec.fields) {
      const value = String(data.get(field.name) ?? '');
      if (field.secret) {
        secret = value || null;
        continue;
      }
      if (field.name === 'allow') publicConfig.allow = value.split(',').map((item) => item.trim()).filter(Boolean);
      else if (field.name === 'retentionDays' || field.name === 'backupAgeHours') {
        publicConfig[field.name] = value === '' ? null : Number(value);
      } else publicConfig[field.name] = value;
    }
    setError(null);
    const body = await ccPost<{ setting: Setting }>(`/infrastructure/${key}`, { publicConfig, secret });
    setNotice(`${body.setting.key} is ${body.setting.status}. ${body.setting.statusDetail}`);
    await reload();
  }

  return (
    <div className="ms-plat-panel-stack ms-infra-page">
      {(error || notice) && (
        <div className="ms-plat-infra-alerts">
          {error ? <Alert tone="error">{error}</Alert> : null}
          {notice ? <Alert tone="info">{notice}</Alert> : null}
        </div>
      )}

      <PlatformDeskCallout>
        Saved configuration is not a live connection. Off-host recovery and external alert delivery stay
        unverified until those checks succeed.
      </PlatformDeskCallout>

      <PlatformSection
        title="Infrastructure areas"
        description="Hosting, domain, backup, secrets, alerts, and egress — each area persists independently on the control plane."
        actions={
          <Button type="button" variant="secondary" disabled={loading} onClick={() => void reload()}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        }
      >
        {loading && settings.length === 0 ? (
          <p className="ms-ov-quiet">Loading infrastructure settings…</p>
        ) : (
          <div className="ms-plat-infra-grid" role="list">
            {settings.map((setting) => {
              const spec = FORMS[setting.key];
              if (!spec) return null;
              return (
                <article key={setting.key} className="ms-plat-infra-card" role="listitem">
                  <header className="ms-plat-infra-card-head">
                    <h3>{spec.label}</h3>
                    <span className={infraStatusClass(setting.status)}>{setting.status}</span>
                  </header>
                  <p className="ms-plat-infra-summary">{savedSummary(setting)}</p>
                  {setting.statusDetail ? (
                    <p className="ms-plat-infra-detail">{setting.statusDetail}</p>
                  ) : null}
                  <PlatformDeskDisclosure
                    className="ms-plat-disclosure--infra-card"
                    summary="Edit settings"
                  >
                    <form
                      className="ms-plat-infra-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void save(setting.key, event.currentTarget).catch((err: unknown) =>
                          setError(err instanceof Error ? err.message : 'Save failed'),
                        );
                      }}
                    >
                      <div className="ms-plat-form-grid ms-plat-form-grid--stacked ms-plat-infra-fields">
                        {spec.fields.map((field) => (
                          <TextField
                            key={field.name}
                            id={`infra-${setting.key}-${field.name}`}
                            name={field.name}
                            label={field.label}
                            type={field.secret ? 'password' : 'text'}
                            autoComplete="off"
                            defaultValue={field.secret ? '' : defaultFieldValue(setting, field.name)}
                            hint={
                              field.secret && setting.secretConfigured
                                ? 'Leave blank to keep stored secret.'
                                : undefined
                            }
                          />
                        ))}
                      </div>
                      <div className="ms-plat-infra-actions">
                        <Button type="submit">Save</Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            void ccPost(`/infrastructure/${setting.key}/verify`, {})
                              .then(() => reload())
                              .catch((err: unknown) =>
                                setError(err instanceof Error ? err.message : 'Verification failed'),
                              );
                          }}
                        >
                          Check
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            void ccPost(`/infrastructure/${setting.key}/rollback`, {})
                              .then(() => reload())
                              .catch((err: unknown) =>
                                setError(err instanceof Error ? err.message : 'Rollback failed'),
                              );
                          }}
                        >
                          Roll back
                        </Button>
                      </div>
                    </form>
                  </PlatformDeskDisclosure>
                </article>
              );
            })}
          </div>
        )}
      </PlatformSection>

      <PlatformSection
        className="ms-plat-infra-test-section"
        title="Monitoring test"
        description="Send one alert through the configured delivery path."
      >
        <div className="ms-plat-form-actions ms-plat-form-actions--compact">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void ccPost<{ delivered: boolean }>('/infrastructure/monitoring/test-delivery', {}).then(
                (result) => {
                  setNotice(
                    result.delivered ? 'A notification was delivered.' : 'No external notification was sent.',
                  );
                },
              );
            }}
          >
            Test alert delivery
          </Button>
        </div>
      </PlatformSection>
    </div>
  );
}