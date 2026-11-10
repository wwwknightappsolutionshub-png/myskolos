'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard, CtrlPage } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

function confirmedLabel(iso: string | null, name: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  const when = Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return `Confirmed. On ${when}${name ? ` by ${name}` : ''}.`;
}

export function DataProtectionClient({ data }: { data: ControlBundle }) {
  const [confirmedAt, setConfirmedAt] = useState(data.settings.dataProtectionConfirmedAt);
  const [confirmedBy, setConfirmedBy] = useState(data.settings.dataProtectionConfirmedByName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const letter = data.parentConsentLetter;
  const label = useMemo(
    () => confirmedLabel(confirmedAt, confirmedBy),
    [confirmedAt, confirmedBy],
  );

  async function confirm() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await browserApi('/school/control-centre/data-protection/confirm', {
        method: 'POST',
      });
      const json = (await res.json()) as {
        settings?: ControlBundle['settings'];
        message?: string;
      };
      if (!res.ok || !json.settings) throw new Error(json.message ?? 'Could not confirm');
      setConfirmedAt(json.settings.dataProtectionConfirmedAt);
      setConfirmedBy(json.settings.dataProtectionConfirmedByName);
      setOk('Confirmation saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm');
    } finally {
      setBusy(false);
    }
  }

  async function copyLetter() {
    try {
      await navigator.clipboard.writeText(letter);
      setOk('Letter copied.');
    } catch {
      setError('Could not copy.');
    }
  }

  function printLetter() {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(
      `<pre style="font-family:Georgia,serif;white-space:pre-wrap;padding:2rem">${letter
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')}</pre>`,
    );
    w.document.close();
    w.print();
  }

  function downloadLetter() {
    const blob = new Blob([letter], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'parent-consent-letter.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <CtrlPage
      title="Data protection"
      detail="Nigerian data protection law asks your school to get each parent’s consent before keeping their child’s details, and to tell families how their information is used. This page helps you do both."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <CtrlCard>
        <strong>Your school’s confirmation</strong>
        {label ? (
          <p className="ms-ccpg-confirmed">{label}</p>
        ) : (
          <>
            <p className="ms-ccpg-muted">Not confirmed yet.</p>
            <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void confirm()}>
              Confirm
            </button>
          </>
        )}
      </CtrlCard>
      <CtrlCard>
        <strong>Letter to parents</strong>
        <p className="ms-ccpg-muted">
          Send this to every family, by email, on WhatsApp or printed, and keep the signed slips with
          each child’s file. It tells parents what you keep and why, and asks their consent, including
          separate consent for health information. Families who apply through your online admission
          form give consent on the form, and parents agree to MySkolOS’s privacy policy when they
          first sign in; MySkolOS keeps a record of both.
        </p>
        <pre className="ms-ccpg-letter">{letter}</pre>
        <div className="ms-ccpg-inline">
          <button type="button" className="ms-led-secondary" onClick={() => void copyLetter()}>
            Copy
          </button>
          <button type="button" className="ms-led-secondary" onClick={printLetter}>
            Print
          </button>
          <button type="button" className="ms-led-secondary" onClick={downloadLetter}>
            Download
          </button>
        </div>
      </CtrlCard>
      <CtrlCard>
        <strong>The documents</strong>
        <ul className="ms-ccpg-docs">
          <li>
            <Link href="/privacy">Data Processing Agreement</Link> — what MySkolOS does with your
            school’s data, and what your school is responsible for.
          </li>
          <li>
            <Link href="/privacy">Privacy Policy</Link> — what is collected, who it is shared with,
            and how long it is kept.
          </li>
          <li>
            <Link href="/terms">Terms of Service</Link> and the{' '}
            <Link href="/terms">Refund Policy</Link>.
          </li>
          <li>
            <Link href="/app/control-centre">Delete your account</Link> — what to tell a parent or
            member of staff who asks. Requests made in the app arrive under Control Centre → Account
            deletion requests.
          </li>
        </ul>
      </CtrlCard>
    </CtrlPage>
  );
}
