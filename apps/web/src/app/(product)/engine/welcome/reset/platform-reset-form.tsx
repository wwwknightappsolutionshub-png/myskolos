'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { PLATFORM_WELCOME_PATH } from '@/lib/auth-surface';

export function PlatformPasswordResetForm() {
  const params = useSearchParams();
  const [token, setToken] = useState('');
  const [tokenFromLink, setTokenFromLink] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  const [manualToken, setManualToken] = useState(false);

  useEffect(() => {
    const t = params.get('token');
    if (t) {
      setToken(t);
      setTokenFromLink(true);
    }
  }, [params]);

  async function onRequestLink(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi('/platform/auth/password-reset/request', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        if (res.status === 403) {
          setError('Too many attempts from this network. Wait a few minutes, then try again.');
          return;
        }
        setError('Unable to send a reset link right now. Try again.');
        return;
      }
      setLinkSent(true);
    } catch {
      setError('Unable to send a reset link.');
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi('/platform/auth/password-reset/confirm', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ token, newPassword: password }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { code?: string };
        if (payload.code === 'PASSWORD_WEAK') {
          setError('Choose a password with at least 12 characters.');
          return;
        }
        setError('Unable to reset password. The link may be invalid or expired.');
        return;
      }
      setDone(true);
    } catch {
      setError('Unable to reset password.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Alert tone="info">
        Password updated. You can{' '}
        <a href={PLATFORM_WELCOME_PATH}>sign in to the platform</a> with your new password (MFA
        still required).
      </Alert>
    );
  }

  if (!tokenFromLink && !manualToken) {
    return (
      <div>
        {linkSent ? (
          <Alert tone="info">
            If a platform administrator account exists for that email, a reset link is on its way.
            Open it within 15 minutes.
          </Alert>
        ) : (
          <form onSubmit={onRequestLink} className="ms-stack">
            <p style={{ color: 'var(--ms-muted)', marginTop: 0 }}>
              Enter your registered platform administrator email. We will send a one-time reset link.
            </p>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <TextField
              id="platform-reset-email"
              label="Email"
              type="email"
              name="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="username"
            />
            <Button type="submit" disabled={busy}>
              {busy ? 'Sending…' : 'Email me a reset link'}
            </Button>
          </form>
        )}
        <p className="ms-auth-meta" style={{ marginTop: '1.25rem' }}>
          Already have a token?{' '}
          <button type="button" className="ms-linkish" onClick={() => setManualToken(true)}>
            Enter it manually
          </button>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="ms-stack">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {tokenFromLink ? (
        <p style={{ color: 'var(--ms-muted)', marginTop: 0 }}>
          Reset link detected. Choose a new password for your platform account (at least 12
          characters).
        </p>
      ) : (
        <TextField
          id="platform-reset-token"
          label="Reset token"
          name="token"
          value={token.trim()}
          onChange={(e) => setToken(e.target.value)}
          required
          autoComplete="off"
        />
      )}
      <TextField
        id="platform-reset-new-password"
        label="New password"
        name="newPassword"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
        minLength={12}
        autoComplete="new-password"
      />
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Update password'}
      </Button>
    </form>
  );
}