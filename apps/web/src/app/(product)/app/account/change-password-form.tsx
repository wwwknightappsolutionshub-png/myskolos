'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, PasswordField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { schoolWelcomeHref } from '@/lib/auth-surface';

export function ChangePasswordForm() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('Choose a different password from your current one.');
      return;
    }
    setBusy(true);
    const res = await browserApi('/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      if (data.code === 'AUTH_FAILED') {
        setError('Current password is incorrect.');
        return;
      }
      if (data.code === 'AUTH_LOGIN_LOCKED' || data.code === 'AUTH_RATE_LIMITED') {
        setError(data.message ?? 'Too many attempts — try again later.');
        return;
      }
      setError(data.message ?? data.code ?? 'Could not update password.');
      return;
    }
    const returnTo = schoolWelcomeHref('/app');
    const sep = returnTo.includes('?') ? '&' : '?';
    router.replace(`${returnTo}${sep}password_changed=1`);
    router.refresh();
  }

  return (
    <form className="ms-led-dock ms-account-panel" onSubmit={(e) => void submit(e)} noValidate>
      <header className="ms-led-dock-head">
        <div>
          <h3>Change password</h3>
          <p className="ms-led-meta">School-local sign-in only. Saving signs out every device.</p>
        </div>
      </header>
      <div className="ms-led-dock-form ms-account-form">
        {error ? <Alert tone="error">{error}</Alert> : null}
        <PasswordField
          id="account-current-password"
          label="Current password"
          name="currentPassword"
          required
          minLength={1}
          autoComplete="current-password"
          disabled={busy}
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
        <PasswordField
          id="account-new-password"
          label="New password"
          name="newPassword"
          required
          minLength={8}
          autoComplete="new-password"
          disabled={busy}
          hint="At least 8 characters. Use a unique passphrase you do not reuse elsewhere."
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
        <PasswordField
          id="account-confirm-password"
          label="Confirm new password"
          name="confirmPassword"
          required
          minLength={8}
          autoComplete="new-password"
          disabled={busy}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
        />
        <button type="submit" className="ms-led-primary ms-account-submit" disabled={busy}>
          {busy ? 'Saving…' : 'Update password'}
        </button>
      </div>
    </form>
  );
}