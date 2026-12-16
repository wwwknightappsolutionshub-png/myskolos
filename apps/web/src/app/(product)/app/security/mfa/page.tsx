'use client';

import { FormEvent, useEffect, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashHero, DashShell } from '@/components/dash/DashLayout';

type StartPayload = {
  otpauthUri: string;
  secretBase32: string;
  pendingExpiresAt: string;
};

export default function MfaEnrollPage() {
  const router = useRouter();
  const formId = useId();
  const [start, setStart] = useState<StartPayload | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setBusy(true);
      try {
        const res = await browserApi('/auth/mfa/enroll/start', {
          method: 'POST',
          csrf: true,
          body: '{}',
        });
        if (!res.ok) {
          if (!cancelled) {
            setError('Unable to start authenticator setup.');
          }
          return;
        }
        const body = (await res.json()) as StartPayload;
        if (!cancelled) setStart(body);
      } catch {
        if (!cancelled) setError('Unable to start authenticator setup.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onConfirm(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus('Confirming…');
    try {
      const res = await browserApi('/auth/mfa/enroll/confirm', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ code: code.replace(/\s+/g, '') }),
      });
      if (!res.ok) {
        setError('Code was not accepted. Check the authenticator and try again.');
        setStatus('Confirmation failed');
        return;
      }
      const body = (await res.json()) as { recoveryCodes?: string[] };
      setRecoveryCodes(body.recoveryCodes ?? []);
      setStatus('Authenticator enabled');
    } catch {
      setError('Unable to confirm authenticator setup.');
      setStatus('Confirmation failed');
    } finally {
      setBusy(false);
    }
  }

  if (recoveryCodes) {
    return (
      <DashShell>
        <DashHero
          kicker="Account security"
          title="Authenticator enabled"
          purpose="Save these recovery codes now. Each code works once. They will not be shown again."
        />
        <Alert tone="info">
          Save these recovery codes now. Each code works once. They will not be shown again.
        </Alert>
        <ul aria-label="Recovery codes">
          {recoveryCodes.map((c) => (
            <li key={c}>
              <code>{c}</code>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          onClick={() => {
            router.replace('/welcome');
            router.refresh();
          }}
        >
          Continue to sign in
        </Button>
      </DashShell>
    );
  }

  return (
    <DashShell>
      <DashHero
        kicker="Account security"
        title="Set up authenticator"
        purpose="Multi-factor authentication is required before you can use school records. Add this school account to an authenticator app, then enter a 6-digit code."
      />
      {error ? <Alert tone="error">{error}</Alert> : null}
      {start ? (
        <>
          <p>
            <strong>Account key</strong> (enter manually if you cannot scan a QR code):
          </p>
          <p>
            <code aria-label="Authenticator secret">{start.secretBase32}</code>
          </p>
          <details>
            <summary>Provisioning URI</summary>
            <p style={{ wordBreak: 'break-all' }}>
              <code>{start.otpauthUri}</code>
            </p>
          </details>
          <form onSubmit={onConfirm} aria-describedby={`${formId}-status`} noValidate>
            <TextField
              id={`${formId}-code`}
              label="Authenticator code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <p id={`${formId}-status`} className="ms-sr-only" aria-live="polite">
              {status}
            </p>
            <Button type="submit" disabled={busy}>
              {busy ? 'Confirming…' : 'Confirm and enable'}
            </Button>
          </form>
        </>
      ) : (
        <p>{busy ? 'Preparing enrollment…' : 'Loading…'}</p>
      )}
    </DashShell>
  );
}
