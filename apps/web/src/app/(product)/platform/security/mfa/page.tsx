'use client';

import { FormEvent, useEffect, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type StartPayload = {
  otpauthUri: string;
  secretBase32: string;
  pendingExpiresAt: string;
};

export default function PlatformMfaEnrollPage() {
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
        const res = await browserApi('/platform/auth/mfa/enroll/start', {
          method: 'POST',
          csrf: true,
          body: '{}',
        });
        if (!res.ok) {
          if (!cancelled) setError('Unable to start authenticator setup.');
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
    try {
      const res = await browserApi('/platform/auth/mfa/enroll/confirm', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ code: code.replace(/\s+/g, '') }),
      });
      if (!res.ok) {
        setError('Code was not accepted.');
        return;
      }
      const body = (await res.json()) as { recoveryCodes?: string[] };
      setRecoveryCodes(body.recoveryCodes ?? []);
      setStatus('Authenticator enabled');
    } catch {
      setError('Unable to confirm authenticator setup.');
    } finally {
      setBusy(false);
    }
  }

  if (recoveryCodes) {
    return (
      <main className="ms-page">
        <h1>Authenticator enabled</h1>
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
            router.replace('/engine/welcome');
            router.refresh();
          }}
        >
          Continue to sign in
        </Button>
      </main>
    );
  }

  return (
    <main className="ms-page">
      <h1>Set up platform authenticator</h1>
      <p>
        Multi-factor authentication is required for platform administrators before privileged
        control-plane access.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {start ? (
        <>
          <p>
            <strong>Account key</strong>:
          </p>
          <p>
            <code aria-label="Authenticator secret">{start.secretBase32}</code>
          </p>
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
              Confirm and enable
            </Button>
          </form>
        </>
      ) : (
        <p>{busy ? 'Preparing enrollment…' : 'Loading…'}</p>
      )}
    </main>
  );
}
