'use client';

import React, { FormEvent, useId, useState } from 'react';
import { CONTACT_HONEYPOT_FIELD } from '@/lib/marketing-contact-honeypot';
import { clampAsciiInput, clampAsciiPhone } from '@/lib/marketing-form-input';

type SubmitResult =
  | { ok: true; code: 'ACCEPTED'; welcomeDispatched?: boolean }
  | { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };

export function JoinFormClient({
  panelTitle,
  panelCopy,
  submitLabel,
  formNote,
}: {
  panelTitle: string;
  panelCopy?: string | null;
  submitLabel?: string | null;
  formNote?: string | null;
}) {
  const feedbackId = useId();
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);

  const fieldErrors = result?.ok === false ? result.fieldErrors : undefined;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch('/api/marketing/early-access', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          email,
          whatsapp,
          [CONTACT_HONEYPOT_FIELD]: honeypot,
        }),
      });
      const text = await res.text();
      let body: SubmitResult;
      try {
        body = JSON.parse(text) as SubmitResult;
      } catch {
        setResult({
          ok: false,
          code: 'BAD_RESPONSE',
          message: 'Unexpected response. Try again later.',
        });
        return;
      }
      setResult(body);
      if (body.ok) {
        setEmail('');
        setWhatsapp('');
      }
    } catch {
      setResult({
        ok: false,
        code: 'NETWORK',
        message: 'Could not complete the request. Check your connection and try again.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="join-panel join-panel--secure">
      <h3 className="display on-dark join-panel-title">{panelTitle}</h3>
      {panelCopy ? <p className="join-copy">{panelCopy}</p> : null}
      <form className="join-form" onSubmit={onSubmit} noValidate aria-describedby={`${feedbackId}-note`}>
        <input
          className="join-honeypot"
          name={CONTACT_HONEYPOT_FIELD}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
        />
        <label className="sr-only" htmlFor="mkt-email">
          Email address
        </label>
        <input
          id="mkt-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@yourschool.com"
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(clampAsciiInput(e.target.value, 254))}
          aria-invalid={Boolean(fieldErrors?.email) || undefined}
        />
        {fieldErrors?.email ? (
          <p className="join-field-error" role="alert">
            {fieldErrors.email}
          </p>
        ) : null}
        <label className="sr-only" htmlFor="mkt-whatsapp">
          WhatsApp number (optional)
        </label>
        <input
          id="mkt-whatsapp"
          name="whatsapp"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          placeholder="e.g. 08012345678"
          maxLength={24}
          value={whatsapp}
          onChange={(e) => setWhatsapp(clampAsciiPhone(e.target.value, 24))}
          aria-invalid={Boolean(fieldErrors?.whatsapp) || undefined}
        />
        {fieldErrors?.whatsapp ? (
          <p className="join-field-error" role="alert">
            {fieldErrors.whatsapp}
          </p>
        ) : null}
        <button className="btn btn-light btn-wide" type="submit" disabled={busy}>
          {busy ? 'Submitting…' : submitLabel || 'Join early access'}{' '}
          {!busy ? <span aria-hidden="true">→</span> : null}
        </button>
        {formNote ? (
          <p id={`${feedbackId}-note`} className="form-note">
            {formNote}
          </p>
        ) : null}
        {result?.ok === true ? (
          <p className="form-feedback form-feedback--success" role="status" aria-live="polite">
            Thank you — we have received your interest and you will be welcome shortly.
          </p>
        ) : null}
        {result?.ok === false && !fieldErrors ? (
          <p className="form-feedback form-feedback--error" role="alert">
            {result.message}
          </p>
        ) : null}
      </form>
    </div>
  );
}