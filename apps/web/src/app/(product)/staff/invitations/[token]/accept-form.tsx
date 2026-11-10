'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

export function StaffInviteAcceptForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState(false);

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
      const res = await browserApi('/auth/staff-invite/consume', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ token, newPassword: password }),
      });
      const body = (await res.json().catch(() => null)) as {
        code?: string;
        message?: string;
        next?: string;
      } | null;
      if (!res.ok) {
        setError(
          body?.message ||
            (body?.code === 'INVITE_INVALID'
              ? 'This invite link is invalid or expired.'
              : 'Unable to activate your account.'),
        );
        return;
      }
      setToast(true);
      window.setTimeout(() => {
        router.replace(body?.next || '/app');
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
          Successful — taking you into the school workspace…
        </div>
      ) : null}
      <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.85rem' }}>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <TextField
          id="staff-activate-password"
          label="Create password"
          type="password"
          value={password}
          onChange={(ev) => setPassword(ev.target.value)}
          required
          autoComplete="new-password"
          hint="At least 10 characters."
        />
        <TextField
          id="staff-activate-confirm"
          label="Confirm password"
          type="password"
          value={confirm}
          onChange={(ev) => setConfirm(ev.target.value)}
          required
          autoComplete="new-password"
        />
        <Button type="submit" disabled={busy || !token || toast}>
          {busy ? 'Activating…' : 'Create password & continue'}
        </Button>
      </form>
    </div>
  );
}
