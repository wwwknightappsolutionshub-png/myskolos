'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

export function OwnerActivateForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState(false);

  useEffect(() => {
    const t = params.get('token');
    if (t) setToken(t);
  }, [params]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError('Password must be at least 10 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await browserApi('/auth/owner-invite/consume', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ token, newPassword: password }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
        setError(
          body?.message ||
            (body?.code === 'INVITE_INVALID'
              ? 'This invite link is invalid or expired.'
              : 'Unable to activate your account.'),
        );
        return;
      }
      const data = (await res.json()) as { next?: string };
      setToast(true);
      window.setTimeout(() => {
        router.replace(data.next || '/app/setup');
        router.refresh();
      }, 900);
    } catch {
      setError('Unable to activate your account.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-activate">
      {toast ? (
        <div className="ms-toast ms-toast--ok" role="status" aria-live="polite">
          Successful — taking you to school onboarding…
        </div>
      ) : null}
      <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.85rem' }}>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {!params.get('token') ? (
          <TextField
            id="activate-token"
            label="Invite token"
            value={token}
            onChange={(ev) => setToken(ev.target.value)}
            required
            hint="Paste the token from your owner invite link if it is not in the URL."
          />
        ) : null}
        <TextField
          id="activate-password"
          label="Create password"
          type="password"
          value={password}
          onChange={(ev) => setPassword(ev.target.value)}
          required
          autoComplete="new-password"
          hint="At least 10 characters for your new school owner password."
        />
        <TextField
          id="activate-confirm"
          label="Confirm password"
          type="password"
          value={confirm}
          onChange={(ev) => setConfirm(ev.target.value)}
          required
          autoComplete="new-password"
          hint="Re-enter the same password to confirm."
        />
        <Button type="submit" disabled={busy || !token || toast}>
          {busy ? 'Activating…' : 'Create password & continue'}
        </Button>
      </form>
    </div>
  );
}
