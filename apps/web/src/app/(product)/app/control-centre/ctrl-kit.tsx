'use client';

import { FormEvent, ReactNode, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashHero, DashShell } from '@/components/dash/DashLayout';

export function CtrlPage({
  title,
  detail,
  home = false,
  actions,
  children,
}: {
  title: string;
  detail: string;
  home?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <DashShell>
      <DashHero
        kicker="Control centre"
        title={title}
        purpose={detail}
        aside={
          home ? null : (
            <p className="ms-ccpg-back">
              <Link href="/app/control-centre">Control Centre</Link>
            </p>
          )
        }
      />
      {actions ? <div className="ms-ctrl-actions">{actions}</div> : null}
      <div className="ms-ctrl-frame">{children}</div>
    </DashShell>
  );
}

/** Full-screen success toast; auto-hides after `durationMs`. */
export function CtrlFlash({
  message,
  open,
  onDone,
  durationMs = 3000,
}: {
  message: string;
  open: boolean;
  onDone: () => void;
  durationMs?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(onDone, durationMs);
    return () => window.clearTimeout(timer);
  }, [open, onDone, durationMs]);
  if (!open) return null;
  return (
    <div className="ms-ctrl-flash" role="status" aria-live="polite">
      <p className="ms-ctrl-flash-card">{message}</p>
    </div>
  );
}

export function CtrlCard({ children }: { children: ReactNode }) {
  return <section className="ms-ccpg-card">{children}</section>;
}

export function CtrlToggle({
  on,
  disabled,
  onChange,
  label,
}: {
  on: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`ms-ccpg-switch${on ? ' is-on' : ''}${disabled ? ' is-off' : ''}`}
      onClick={() => {
        if (!disabled) onChange(!on);
      }}
    />
  );
}

export async function patchControl(body: Record<string, unknown>) {
  const res = await browserApi('/school/control-centre', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { message?: string; code?: string };
  if (!res.ok) throw new Error(json.message ?? json.code ?? 'Could not save');
  return json;
}

export function CtrlSaveForm({
  children,
  payload,
  label,
  onSaved,
}: {
  children: ReactNode;
  payload: Record<string, unknown>;
  label: string;
  onSaved?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await patchControl(payload);
      setOk('Saved.');
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="ms-ccpg-form">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      {children}
      <button type="submit" className="ms-led-primary" disabled={busy}>
        {busy ? 'Saving…' : label}
      </button>
    </form>
  );
}
