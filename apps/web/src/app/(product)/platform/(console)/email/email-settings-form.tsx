'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Settings = {
  mode: string;
  fromAddress: string | null;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpUser: string | null;
  smtpPasswordSecretRefConfigured: boolean;
  smtpSecure: boolean;
};

const MODE_HELP: Record<string, string> = {
  disabled: 'No system emails are sent (password reset, onboarding reminders, invites).',
  outbox: 'Writes to a local outbox file for lab checks. Not proof of delivery.',
  smtp: 'Sends through a generic SMTP host. Password must be an env: or file: secret ref.',
};

export function PlatformEmailSettingsForm() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [mode, setMode] = useState('disabled');
  const [fromAddress, setFromAddress] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPasswordSecretRef, setSmtpPasswordSecretRef] = useState('');
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await browserApi('/platform/email-settings', { method: 'GET', csrf: false });
        if (!res.ok) {
          setError('Unable to load email settings.');
          setLoaded(true);
          return;
        }
        const data = (await res.json()) as Settings;
        setSettings(data);
        setMode(data.mode);
        setFromAddress(data.fromAddress ?? '');
        setSmtpHost(data.smtpHost ?? '');
        setSmtpPort(data.smtpPort != null ? String(data.smtpPort) : '587');
        setSmtpUser(data.smtpUser ?? '');
        setSmtpSecure(data.smtpSecure);
      } catch {
        setError('Unable to load email settings.');
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus('');
    try {
      if (mode === 'smtp') {
        if (!smtpHost.trim() || !fromAddress.trim()) {
          setError('SMTP mode needs a From address and SMTP host.');
          return;
        }
        const secret = smtpPasswordSecretRef.trim();
        const needsSecret = !settings?.smtpPasswordSecretRefConfigured && !secret;
        if (needsSecret) {
          setError(
            'Enter a password secret ref (for example env:SMTP_PASSWORD). Put the real password in the server .env, not in this field.',
          );
          return;
        }
        if (secret && !secret.startsWith('env:') && !secret.startsWith('file:')) {
          setError('Password secret ref must start with env: or file: — never paste the raw SMTP password.');
          return;
        }
      }
      const body: Record<string, unknown> = {
        mode,
        fromAddress: fromAddress || null,
        smtpHost: smtpHost || null,
        smtpPort: smtpPort ? Number(smtpPort) : null,
        smtpUser: smtpUser || null,
        smtpSecure,
      };
      if (smtpPasswordSecretRef.trim()) {
        body.smtpPasswordSecretRef = smtpPasswordSecretRef.trim();
      }
      const res = await browserApi('/platform/email-settings', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as {
          code?: string;
          message?: string;
        } | null;
        const detail = payload?.message ?? payload?.code;
        setError(
          detail
            ? `Save failed: ${detail}`
            : 'Save failed. Check mode and SMTP fields.',
        );
        return;
      }
      const data = (await res.json()) as Settings;
      setSettings(data);
      setStatus('Settings saved.');
      setSmtpPasswordSecretRef('');
    } catch {
      setError('Save failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-em">
      {(error || status) && (
        <div className="ms-sg-alerts">
          {error ? <Alert tone="error">{error}</Alert> : null}
          {status ? <Alert tone="info">{status}</Alert> : null}
        </div>
      )}

      <div className="ms-em-layout">
        <section className="ms-desk-panel ms-sg-panel" aria-labelledby="em-config-heading">
          <header className="ms-desk-panel-head ms-sg-panel-head ms-em-head">
            <div>
              <h2 id="em-config-heading">Delivery</h2>
              <p>System email for resets, invites, and onboarding reminders.</p>
            </div>
            <span className="ms-plat-badge">{loaded ? mode : '…'}</span>
          </header>

          <form onSubmit={onSubmit} className="ms-em-form">
            <div className="ms-field">
              <span className="ms-label" id="em-mode-label">
                Mode
              </span>
              <div
                className="ms-em-seg"
                role="radiogroup"
                aria-labelledby="em-mode-label"
              >
                {(['disabled', 'outbox', 'smtp'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={mode === value}
                    className={mode === value ? 'is-active' : undefined}
                    onClick={() => setMode(value)}
                  >
                    {value}
                  </button>
                ))}
              </div>
              <p className="ms-em-help">{MODE_HELP[mode]}</p>
            </div>

            <div className="ms-field">
              <label className="ms-label" htmlFor="email-from">
                From address
              </label>
              <input
                id="email-from"
                className="ms-input"
                type="email"
                value={fromAddress}
                onChange={(e) => setFromAddress(e.target.value)}
                placeholder="noreply@myskolos.com"
                autoComplete="off"
              />
              <p className="ms-em-help">
                All system emails and reminders use this From address. When empty, sends use{' '}
                MAILBOX_NOREPLY from server env on boot; saving here overrides that in the dashboard.
              </p>
            </div>

            {mode === 'smtp' ? (
              <div className="ms-em-smtp-block">
                <div className="ms-em-smtp-cols">
                  <div className="ms-field">
                    <label className="ms-label" htmlFor="email-smtp-host">
                      SMTP host
                    </label>
                    <input
                      id="email-smtp-host"
                      className="ms-input"
                      value={smtpHost}
                      onChange={(e) => setSmtpHost(e.target.value)}
                      placeholder="smtp.example.test"
                      autoComplete="off"
                    />
                  </div>
                  <div className="ms-field">
                    <label className="ms-label" htmlFor="email-smtp-port">
                      Port
                    </label>
                    <input
                      id="email-smtp-port"
                      className="ms-input"
                      inputMode="numeric"
                      value={smtpPort}
                      onChange={(e) => setSmtpPort(e.target.value)}
                    />
                  </div>
                </div>
                <div className="ms-field">
                  <label className="ms-label" htmlFor="email-smtp-user">
                    Username
                  </label>
                  <input
                    id="email-smtp-user"
                    className="ms-input"
                    value={smtpUser}
                    onChange={(e) => setSmtpUser(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className="ms-field">
                  <label className="ms-label" htmlFor="email-smtp-secret-ref">
                    Password secret ref
                  </label>
                  <input
                    id="email-smtp-secret-ref"
                    className="ms-input"
                    value={smtpPasswordSecretRef}
                    onChange={(e) => setSmtpPasswordSecretRef(e.target.value)}
                    placeholder="env:SMTP_PASSWORD"
                    autoComplete="off"
                  />
                  <p className="ms-em-help">
                    {settings?.smtpPasswordSecretRefConfigured
                      ? 'Secret ref already stored. Leave blank to keep it.'
                      : 'Example: env:SMTP_PASSWORD with SMTP_PASSWORD set in infra/deploy .env on the API container — never paste the raw password here.'}
                  </p>
                </div>
                <label className="ms-em-check" htmlFor="email-smtp-secure">
                  <input
                    id="email-smtp-secure"
                    type="checkbox"
                    checked={smtpSecure}
                    onChange={(e) => setSmtpSecure(e.target.checked)}
                  />
                  Use TLS
                </label>
              </div>
            ) : null}

            <Button type="submit" disabled={busy || !loaded}>
              {busy ? 'Saving…' : 'Save settings'}
            </Button>
          </form>
        </section>

        <aside className="ms-em-aside" aria-label="Mode reference">
          <h2>Modes</h2>
          <dl>
            <div>
              <dt>disabled</dt>
              <dd>Blocks outbound reset mail.</dd>
            </div>
            <div>
              <dt>outbox</dt>
              <dd>Lab file sink for local acceptance. Not delivery proof.</dd>
            </div>
            <div>
              <dt>smtp</dt>
              <dd>Generic SMTP. Secrets stay in env/file refs.</dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
