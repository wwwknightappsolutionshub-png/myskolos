'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { MagicLinkMfaForm } from '../login-form';

type Phase = 'loading' | 'mfa' | 'error';

function MagicConsumeInner() {
  const router = useRouter();
  const params = useSearchParams();
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = params.get('token');
    if (!token) {
      setError('This sign-in link is missing a token. Request a new link from the sign-in page.');
      setPhase('error');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await browserApi('/auth/magic-link/consume', {
          method: 'POST',
          csrf: true,
          body: JSON.stringify({ token }),
        });
        if (cancelled) return;
        if (!res.ok) {
          setError('This sign-in link is invalid or has expired. Request a new one.');
          setPhase('error');
          return;
        }
        const body = (await res.json()) as { status?: string };
        if (body.status === 'enrollment_required') {
          router.replace('/app/security/mfa');
          router.refresh();
          return;
        }
        if (body.status === 'mfa_required') {
          setPhase('mfa');
          return;
        }
        setError('Unable to complete sign-in from this link.');
        setPhase('error');
      } catch {
        if (!cancelled) {
          setError('Unable to complete sign-in from this link.');
          setPhase('error');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [params, router]);

  if (phase === 'loading') {
    return <p aria-live="polite">Checking your link…</p>;
  }
  if (phase === 'error') {
    return <Alert tone="error">{error}</Alert>;
  }
  return (
    <>
      <p style={{ color: 'var(--ms-muted)' }}>Link accepted. Enter your authenticator code.</p>
      <MagicLinkMfaForm />
    </>
  );
}

export function MagicConsumeClient() {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <MagicConsumeInner />
    </Suspense>
  );
}
