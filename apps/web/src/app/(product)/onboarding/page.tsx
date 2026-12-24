'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, TextField } from '@myskolos/ui';
import { clampAsciiInput, clampAsciiSlug } from '@/lib/marketing-form-input';
import { provisionSchoolAction } from './actions';
import './onboarding-provision.css';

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

  function onDisplayNameChange(value: string) {
    const next = clampAsciiInput(value, 200);
    setDisplayName(next);
    if (!slug || slug === clampAsciiSlug(displayName)) {
      setSlug(clampAsciiSlug(next));
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const data = await provisionSchoolAction({
        displayName: displayName.trim(),
        slug: slug.trim(),
        primaryHost: primaryHost.trim().toLowerCase(),
      });
      if (!data.ok) {
        setError(data.message ?? data.code);
        return;
      }
      setResult({
        tenantId: data.tenantId,
        primaryHost: data.primaryHost,
        lifecycleState: data.lifecycleState,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="onboarding-provision">
      <aside className="onboarding-provision-aside" aria-labelledby="onboarding-title">
        <p className="onboarding-provision-kicker">Tenant provisioning</p>
        <h1 id="onboarding-title">School onboarding</h1>
        <p>
          Creates a control-plane tenant, dedicated database, roles and migrations. Activation only
          occurs after health checks succeed. Use synthetic hosts for evaluation until production
          domains are approved.
        </p>
        <ol className="onboarding-provision-steps">
          <li>
            <span className="onboarding-provision-step-n">1</span>
            <span>Register tenant metadata and trusted host in the control plane.</span>
          </li>
          <li>
            <span className="onboarding-provision-step-n">2</span>
            <span>Provision an isolated PostgreSQL database and apply migrations.</span>
          </li>
          <li>
            <span className="onboarding-provision-step-n">3</span>
            <span>Activate only when health checks pass — fail closed otherwise.</span>
          </li>
        </ol>
        <div className="onboarding-provision-actions">
          <Link href="/app">Control home</Link>
          <Link href="/welcome">Sign in</Link>
        </div>
      </aside>
      <main className="onboarding-provision-main">
        <div className="onboarding-provision-card">
          <h2>Provision a synthetic school</h2>
          <p className="onboarding-lede">
            ASCII-only fields. Server-side provisioning requires a configured secret on this host.
          </p>
          <form onSubmit={onSubmit}>
            <TextField
              id="displayName"
              label="School name"
              value={displayName}
              onChange={(e) => onDisplayNameChange(e.target.value)}
              required
              placeholder="Demo Academy"
              hint="Display name (2–200 ASCII characters)."
              maxLength={200}
            />
            <TextField
              id="slug"
              label="Slug"
              value={slug}
              onChange={(e) => setSlug(clampAsciiSlug(e.target.value))}
              required
              placeholder="demo-academy"
              hint="Lowercase letters, numbers, hyphens only (max 64)."
              maxLength={64}
            />
            <TextField
              id="primaryHost"
              label="Trusted host"
              value={primaryHost}
              onChange={(e) => setPrimaryHost(clampAsciiInput(e.target.value, 253).toLowerCase())}
              required
              placeholder="demo-academy.test.localhost"
              hint="Hostname the registry trusts for this tenant (3–253 ASCII characters)."
              maxLength={253}
            />
            {error ? <Alert tone="error">{error}</Alert> : null}
            {result ? (
              <Alert tone="info">
                Active tenant <strong>{result.tenantId}</strong> at{' '}
                <code>{result.primaryHost}</code>
              </Alert>
            ) : null}
            <Button type="submit" disabled={busy}>
              {busy ? 'Provisioning…' : 'Provision school'}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}