'use client';

import { FormEvent, useState } from 'react';
import { Alert, AppShell, Button, TextField } from '@myskolos/ui';

type ProvisionResult = {
  tenantId?: string;
  lifecycleState?: string;
  primaryHost?: string;
  code?: string;
  message?: string;
};

export default function OnboardingPage() {
  const [displayName, setDisplayName] = useState('Demo Academy');
  const [slug, setSlug] = useState('demo-academy');
  const [primaryHost, setPrimaryHost] = useState('demo-academy.test.localhost');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProvisionResult | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000';
      const res = await fetch(`${apiBase}/api/v1/onboarding/schools`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ displayName, slug, primaryHost }),
      });
      const data = (await res.json().catch(() => ({}))) as ProvisionResult;
      if (!res.ok) {
        setError(data.message ?? data.code ?? `Provisioning failed (${res.status})`);
        return;
      }
      if (data.lifecycleState !== 'ACTIVE') {
        setError(`School not activated (state=${data.lifecycleState ?? 'unknown'})`);
        return;
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      nav={[
        { href: '/app', label: 'Home' },
        { href: '/onboarding', label: 'Onboarding', current: true },
        { href: '/app/students', label: 'Students' },
      ]}
    >
      <h1 className="ms-display" style={{ color: 'var(--ms-navy)' }}>
        School onboarding
      </h1>
      <p style={{ color: 'var(--ms-muted)' }}>
        Creates a control-plane tenant, dedicated database, roles and migrations. Activation only
        occurs after health checks succeed. Synthetic hosts under <code>.localhost</code> (OD-07
        production domains remain open).
      </p>
      <form className="ms-card" onSubmit={onSubmit} style={{ maxWidth: 520 }}>
        <TextField
          id="displayName"
          label="School name"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          required
          placeholder="Demo Academy"
          hint="Display name for provisioning (2–200 characters)."
          maxLength={200}
        />
        <TextField
          id="slug"
          label="Slug"
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          required
          placeholder="demo-academy"
          hint="Lowercase letters, numbers, hyphens only (max 64), e.g. demo-academy."
          maxLength={64}
        />
        <TextField
          id="primaryHost"
          label="Trusted host"
          value={primaryHost}
          onChange={(e) => setPrimaryHost(e.target.value)}
          required
          placeholder="demo-academy.test.localhost"
          hint="Hostname the registry will trust for this tenant (3–253 characters; lab uses .localhost)."
          maxLength={253}
        />
        {error ? <Alert tone="error">{error}</Alert> : null}
        {result ? (
          <Alert>
            Active tenant {result.tenantId} at {result.primaryHost}
          </Alert>
        ) : null}
        <Button type="submit" disabled={busy}>
          {busy ? 'Provisioning…' : 'Provision school'}
        </Button>
      </form>
    </AppShell>
  );
}
