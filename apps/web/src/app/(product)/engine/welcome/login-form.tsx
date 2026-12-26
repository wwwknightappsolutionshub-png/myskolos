'use client';

import { FormEvent, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { PLATFORM_WELCOME_RESET_PATH } from '@/lib/auth-surface';

type Step = 'credentials' | 'mfa';

export function PlatformLoginForm() {
  const router = useRouter();
  const formId = useId();
  const [step, setStep] = useState<Step>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  async function onCredentials(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus('Signing in…');
    try {
      const res = await browserApi('/platform/auth/session', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { code?: string };
        if (payload.code === 'AUTH_RATE_LIMITED' || payload.code === 'AUTH_LOGIN_LOCKED') {
          setError(
            'Too many failed sign-in attempts for this email. Wait a few minutes, then try again.',
          );
          setStatus('Sign-in limited');
          return;
        }
        setError('Unable to sign in. Check your email and password.');
        setStatus('Sign-in failed');
        return;
      }
      const body = (await res.json()) as { status?: string };
      if (body.status === 'enrollment_required') {
        setStatus('Authenticator setup required');
        router.replace('/platform/security/mfa');
        router.refresh();
        return;
      }
      if (body.status === 'mfa_required') {
        setStep('mfa');
        setStatus('Enter authenticator code');
        return;
      }
      setError('Unable to complete sign-in.');
    } catch {
      setError('Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }

  async function onMfa(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = useRecovery
        ? await browserApi('/platform/auth/mfa/challenge/recovery', {
            method: 'POST',
            csrf: true,
            body: JSON.stringify({ recoveryCode }),
          })
        : await browserApi('/platform/auth/mfa/challenge', {
            method: 'POST',
            csrf: true,
            body: JSON.stringify({ code: otp.replace(/\s+/g, '') }),
          });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { code?: string };
        if (payload.code === 'MFA_CHALLENGE_INVALID' || payload.code === 'MFA_CHALLENGE_REQUIRED') {
          setError('This sign-in step expired. Go back and enter your email and password again.');
          setStep('credentials');
          return;
        }
        if (payload.code === 'MFA_RATE_LIMITED') {
          setError('Too many attempts. Wait a few minutes, then sign in again.');
          return;
        }
        setError(
          useRecovery ? 'Recovery code was not accepted.' : 'Authenticator code was not accepted.',
        );
        return;
      }
      router.replace('/platform');
      router.refresh();
    } catch {
      setError('Unable to verify.');
    } finally {
      setBusy(false);
    }
  }

  if (step === 'mfa') {
    return (
      <form onSubmit={onMfa} aria-describedby={`${formId}-status`} noValidate>
        {!useRecovery ? (
          <>
            <p className="ms-auth-hint">
              Open Google Authenticator, Microsoft Authenticator, Authy, or any TOTP app where you
              saved this account. Enter the <strong>6-digit code that changes every ~30 seconds</strong>
              — not the long secret key.
            </p>
            <TextField
              id={`${formId}-otp`}
              label="Authenticator code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="123456"
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </>
        ) : (
          <>
            <p className="ms-auth-hint">
              Use a one-time recovery code from when MFA was set up (if you saved them).
            </p>
            <TextField
              id={`${formId}-recovery`}
              label="Recovery code"
              required
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
            />
          </>
        )}
        {error ? <Alert tone="error">{error}</Alert> : null}
        <p id={`${formId}-status`} className="ms-sr-only" aria-live="polite">
          {status}
        </p>
        <div className="ms-auth-actions">
          <Button type="submit" disabled={busy}>
            {busy ? 'Verifying…' : 'Verify'}
          </Button>
          <p className="ms-auth-actions-alt">
            <button
              type="button"
              className="ms-linkish"
              onClick={() => {
                setUseRecovery(!useRecovery);
                setError(null);
                setOtp('');
                setRecoveryCode('');
              }}
            >
              {useRecovery ? 'Use authenticator code' : 'Use a recovery code'}
            </button>
            <button
              type="button"
              className="ms-linkish"
              onClick={() => {
                setStep('credentials');
                setError(null);
                setOtp('');
                setRecoveryCode('');
                setUseRecovery(false);
              }}
            >
              Back to password
            </button>
          </p>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={onCredentials} aria-describedby={`${formId}-status`} noValidate>
      <TextField
        id={`${formId}-email`}
        label="Email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <TextField
        id={`${formId}-password`}
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <p className="ms-auth-meta" style={{ marginTop: '-0.35rem', marginBottom: '0.85rem' }}>
        <a href={PLATFORM_WELCOME_RESET_PATH}>Forgot password?</a>
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <p id={`${formId}-status`} className="ms-sr-only" aria-live="polite">
        {status}
      </p>
      <Button type="submit" disabled={busy}>
        Sign in
      </Button>
    </form>
  );
}
