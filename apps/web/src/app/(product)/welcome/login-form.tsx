'use client';

import { FormEvent, Suspense, useEffect, useId, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Button, PasswordField, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { safeInternalRedirect } from '@/lib/safe-redirect';
import {
  isBareLoopbackHost,
  LAB_SCHOOL_A_LOGIN,
  LAB_SCHOOL_B_LOGIN,
  schoolLoginErrorMessage,
} from '@/lib/school-login-host';

type Step = 'credentials' | 'magic' | 'mfa' | 'locked';
type Mode = 'password' | 'magic';

function LoginFormInner({
  initialStep = 'credentials' as Step,
  loopbackHost = false,
  schoolHost = '',
}: {
  initialStep?: Step;
  loopbackHost?: boolean;
  schoolHost?: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const formId = useId();
  const errorRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<Mode>(initialStep === 'magic' ? 'magic' : 'password');
  const [step, setStep] = useState<Step>(initialStep === 'mfa' ? 'mfa' : 'credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [magicSent, setMagicSent] = useState(false);
  const [bareHost, setBareHost] = useState(loopbackHost);
  const passwordJustChanged = params.get('password_changed') === '1';

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setBareHost(isBareLoopbackHost(window.location.hostname) || loopbackHost);
    }
  }, [loopbackHost]);

  useEffect(() => {
    if (error) {
      errorRef.current?.focus();
    }
  }, [error]);

  function goAfterAuth(nextPath: string) {
    router.replace(nextPath);
    router.refresh();
  }

  async function onCredentials(e: FormEvent) {
    e.preventDefault();
    if (bareHost) {
      setError(schoolLoginErrorMessage('TENANT_UNKNOWN', true, schoolHost));
      setStatus('Sign-in failed');
      return;
    }
    setBusy(true);
    setError(null);
    setStatus('Signing in…');
    try {
      const res = await browserApi('/auth/session', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { code?: string };
        if (payload.code === 'AUTH_LOGIN_LOCKED' || payload.code === 'AUTH_RATE_LIMITED') {
          setError(schoolLoginErrorMessage(payload.code, bareHost, schoolHost));
          setStatus('Sign-in locked');
          setStep('locked');
          return;
        }
        const typed = email.trim().toLowerCase();
        if (typed === 'platform.admin@local-accept.test') {
          setError(
            'That email is a platform operator account. Open platform sign-in at /engine/welcome — this page only looks up school users on this host.',
          );
        } else {
          setError(schoolLoginErrorMessage(payload.code, bareHost, schoolHost));
        }
        setStatus('Sign-in failed');
        return;
      }
      const body = (await res.json()) as { status?: string };
      if (body.status === 'enrollment_required') {
        setStatus('Authenticator setup required');
        goAfterAuth('/app/security/mfa');
        return;
      }
      if (body.status === 'mfa_required') {
        setStep('mfa');
        setStatus('Enter authenticator code');
        setOtp('');
        setRecoveryCode('');
        return;
      }
      setError('Unable to complete sign-in.');
      setStatus('Sign-in failed');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const code = /csrf/i.test(msg) ? 'CSRF' : 'NETWORK';
      setError(schoolLoginErrorMessage(code, bareHost, schoolHost));
      setStatus('Sign-in failed');
    } finally {
      setBusy(false);
    }
  }

  async function onMagicRequest(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus('Sending sign-in link…');
    try {
      const res = await browserApi('/auth/magic-link/request', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        setError('Unable to send a sign-in link right now. Try again.');
        setStatus('Send failed');
        return;
      }
      setMagicSent(true);
      setStatus('Sign-in link sent if the account exists');
    } catch {
      setError('Unable to send a sign-in link right now. Try again.');
      setStatus('Send failed');
    } finally {
      setBusy(false);
    }
  }

  async function onMfa(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus('Verifying…');
    try {
      const res = useRecovery
        ? await browserApi('/auth/mfa/challenge/recovery', {
            method: 'POST',
            csrf: true,
            body: JSON.stringify({ recoveryCode }),
          })
        : await browserApi('/auth/mfa/challenge', {
            method: 'POST',
            csrf: true,
            body: JSON.stringify({ code: otp.replace(/\s+/g, '') }),
          });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          code?: string;
          message?: string;
          statusCode?: number;
        };
        if (payload.code === 'MFA_RATE_LIMITED') {
          setError('Too many attempts. Wait and try again.');
        } else if (res.status >= 500) {
          setError(
            'Sign-in could not finish after the code was checked (server error). For local lab, apply pending school migrations then try again.',
          );
        } else {
          setError(
            useRecovery
              ? 'Recovery code was not accepted.'
              : 'Authenticator code was not accepted. Use the 6-digit code for this school account’s current secret (re-seed rotates it — delete the old authenticator entry and re-add totpSecret from credentials.json).',
          );
        }
        setStatus('Verification failed');
        return;
      }
      setStatus('Signed in');
      goAfterAuth(safeInternalRedirect(params.get('next')));
    } catch {
      setError('Unable to verify. Try again.');
      setStatus('Verification failed');
    } finally {
      setBusy(false);
    }
  }

  if (step === 'locked') {
    return (
      <div>
        <Alert tone="error">
          This email is locked after too many failed sign-in attempts. Reset your password to regain
          access.
        </Alert>
        <p style={{ marginTop: '1rem' }}>
          <a className="ms-btn" href="/welcome/reset">
            Reset password
          </a>
        </p>
        <p style={{ marginTop: '1rem' }}>
          <button
            type="button"
            className="ms-linkish"
            onClick={() => {
              setStep('credentials');
              setError(null);
            }}
          >
            Back
          </button>
        </p>
      </div>
    );
  }

  if (step === 'mfa') {
    return (
      <form onSubmit={onMfa} aria-describedby={`${formId}-status`} noValidate>
        {!useRecovery ? (
          <>
            <p className="ms-auth-hint">
              Open Google Authenticator, Microsoft Authenticator, Authy, or any TOTP app. Enter the{' '}
              <strong>6-digit code</strong> that changes every ~30 seconds — not the long secret key.
            </p>
            <TextField
              id={`${formId}-otp`}
              label="Authenticator code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="123456"
              hint="Six-digit TOTP code from your authenticator app (not the setup secret)."
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              aria-invalid={error ? true : undefined}
            />
          </>
        ) : (
          <>
            <p className="ms-auth-hint">Use a one-time recovery code if you saved them at MFA setup.</p>
            <TextField
              id={`${formId}-recovery`}
              label="Recovery code"
              autoComplete="off"
              required
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              hint="One-time recovery code from MFA setup (single use)."
              aria-invalid={error ? true : undefined}
            />
          </>
        )}
        {error ? (
          <Alert ref={errorRef} tone="error" id={`${formId}-error`}>
            {error}
          </Alert>
        ) : null}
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
                setUseRecovery((v) => !v);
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
                setStatus('');
              }}
            >
              Back
            </button>
          </p>
        </div>
      </form>
    );
  }

  if (bareHost) {
    return (
      <div>
        <Alert tone="error">
          School accounts are host-bound (one school = one hostname). Signing in here cannot look up
          a school password.
        </Alert>
        <form aria-describedby={`${formId}-status`} noValidate onSubmit={(e) => e.preventDefault()}>
          <TextField
            id={`${formId}-email`}
            label="Email"
            type="email"
            required
            disabled
            value=""
            onChange={() => undefined}
            autoComplete="username"
            hint="Open a school hostname first. Email is looked up only on that host."
          />
          <TextField
            id={`${formId}-password`}
            label="Password"
            type="password"
            required
            disabled
            value=""
            onChange={() => undefined}
            autoComplete="current-password"
          />
          <p id={`${formId}-status`} className="ms-sr-only" aria-live="polite">
            Use a school hostname to sign in
          </p>
          <Button type="submit" disabled>
            Sign in
          </Button>
        </form>
        <p style={{ marginTop: '1rem' }}>
          <a className="ms-btn" href={LAB_SCHOOL_A_LOGIN}>
            School A sign-in
          </a>
        </p>
        <p style={{ marginTop: '1rem' }}>
          <a href={LAB_SCHOOL_B_LOGIN}>School B sign-in</a>
          {' · '}
          <a href="/engine/welcome">Platform operator</a>
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="ms-auth-mode" role="tablist" aria-label="Sign-in method">
        <button
          type="button"
          role="tab"
          className={`ms-auth-mode-btn${mode === 'password' ? ' is-active' : ''}`}
          aria-selected={mode === 'password'}
          onClick={() => {
            setMode('password');
            setMagicSent(false);
            setError(null);
          }}
        >
          Password
        </button>
        <button
          type="button"
          role="tab"
          className={`ms-auth-mode-btn${mode === 'magic' ? ' is-active' : ''}`}
          aria-selected={mode === 'magic'}
          onClick={() => {
            setMode('magic');
            setError(null);
          }}
        >
          Email link
        </button>
      </div>

      {mode === 'magic' ? (
        magicSent ? (
          <Alert tone="info">
            If an account exists for that email on this school, a sign-in link is on its way. Open it
            within 15 minutes. You may still need your authenticator code.
          </Alert>
        ) : (
          <form onSubmit={onMagicRequest} aria-describedby={`${formId}-status`} noValidate>
            <p style={{ color: 'var(--ms-muted)', marginTop: 0 }}>
              We email a one-time link. Authenticator is still required when MFA is enabled.
            </p>
            <TextField
              id={`${formId}-magic-email`}
              label="Email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teacher@accept-a.lab.localhost"
              hint="School-local account email for this hostname only (no cross-school discovery)."
              aria-invalid={error ? true : undefined}
            />
            {error ? (
              <Alert ref={errorRef} tone="error" id={`${formId}-error`}>
                {error}
              </Alert>
            ) : null}
            <p id={`${formId}-status`} className="ms-sr-only" aria-live="polite">
              {status}
            </p>
            <Button type="submit" disabled={busy}>
              {busy ? 'Sending…' : 'Email me a link'}
            </Button>
          </form>
        )
      ) : (
        <form onSubmit={onCredentials} aria-describedby={`${formId}-status`} noValidate>
          {passwordJustChanged ? (
            <Alert tone="info">Password updated on every device. Sign in with your new password.</Alert>
          ) : null}
          <TextField
            id={`${formId}-email`}
            label="Email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="teacher@accept-a.lab.localhost"
            autoComplete={schoolHost.endsWith('.lab.localhost') ? 'off' : 'username'}
            hint={
              schoolHost.endsWith('.lab.localhost')
                ? 'This email is looked up only on this school host (School A and School B are separate).'
                : 'Sign-in email for an account on this school host.'
            }
            aria-invalid={error ? true : undefined}
          />
          <PasswordField
            id={`${formId}-password`}
            label="Password"
            autoComplete={schoolHost.endsWith('.lab.localhost') ? 'off' : 'current-password'}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={
              schoolHost.endsWith('.lab.localhost')
                ? 'Lab password is accounts.<role>.password in %LOCALAPPDATA%\\MySkolOS\\local-acceptance\\credentials.json (not totpSecret).'
                : 'Your school account password.'
            }
            aria-invalid={error ? true : undefined}
          />
          {error ? (
            <Alert ref={errorRef} tone="error" id={`${formId}-error`}>
              {error}
            </Alert>
          ) : null}
          <p id={`${formId}-status`} className="ms-sr-only" aria-live="polite">
            {status}
          </p>
          <Button type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      )}
    </div>
  );
}

export function LoginForm({
  loopbackHost = false,
  schoolHost = '',
}: {
  loopbackHost?: boolean;
  schoolHost?: string;
}) {
  return (
    <Suspense fallback={<p>Loading sign-in…</p>}>
      <LoginFormInner loopbackHost={loopbackHost} schoolHost={schoolHost} />
    </Suspense>
  );
}

/** Used after opening an emailed magic link — starts on MFA when consume succeeded. */
export function MagicLinkMfaForm() {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <LoginFormInner initialStep="mfa" />
    </Suspense>
  );
}
