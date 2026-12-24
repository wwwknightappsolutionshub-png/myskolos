'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { CONTACT_HONEYPOT_FIELD } from '@/lib/marketing-contact-honeypot';
import { clampAsciiInput } from '@/lib/marketing-form-input';

type SubmitResult =
  | { ok: true; code: 'ACCEPTED'; welcomeDispatched?: boolean }
  | { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };

export function ContactForm() {
  const feedbackId = useId();
  const errorRef = useRef<HTMLDivElement | null>(null);
  const successRef = useRef<HTMLDivElement | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [organisation, setOrganisation] = useState('');
  const [message, setMessage] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);

  useEffect(() => {
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (result?.ok === false) {
      errorRef.current?.focus();
    } else if (result?.ok === true) {
      successRef.current?.focus();
    }
  }, [result]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch('/api/marketing/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          name,
          email,
          organisation,
          message,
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
          message: 'The contact service returned an unexpected response. Try again later.',
        });
        return;
      }
      setResult(body);
      if (body.ok) {
        setName('');
        setEmail('');
        setOrganisation('');
        setMessage('');
      }
    } catch {
      setResult({
        ok: false,
        code: 'NETWORK',
        message: 'The request could not be completed. Check your connection and try again.',
      });
    } finally {
      setBusy(false);
    }
  }

  const fieldErrors = result?.ok === false ? result.fieldErrors : undefined;
  const errorSummaryId = `${feedbackId}-error`;
  const successId = `${feedbackId}-success`;

  return (
    <div className="inquiry-studio">
      <div className="inquiry-studio-rail" aria-hidden="true">
        <p className="inquiry-studio-kicker">Secure operator channel</p>
        <ul>
          <li>ASCII-only fields validated on your device and on the server</li>
          <li>No pupil names, marks, fees or school records in this form</li>
          <li>Rate-limited ingest with origin checks on production hosts</li>
        </ul>
      </div>
      <form
        className="inquiry-studio-form"
        onSubmit={onSubmit}
        noValidate
        data-hydrated={hydrated ? 'true' : 'false'}
        data-testid="marketing-contact-form"
        aria-describedby="contact-form-help"
      >
        <p id="contact-form-help" className="inquiry-studio-help">
          Fields are validated on the server. Do not include pupil names, marks, fees or other school
          records. Outbound email delivery depends on approved mail configuration.
        </p>
        {result?.ok === false ? (
          <Alert
            ref={errorRef}
            tone="error"
            id={errorSummaryId}
            data-testid="contact-form-error"
            aria-labelledby={errorSummaryId}
          >
            <strong>Unable to submit inquiry.</strong> {result.message}
            {fieldErrors
              ? Object.values(fieldErrors).map((err) => (
                  <span key={err} style={{ display: 'block' }}>
                    {err}
                  </span>
                ))
              : null}
          </Alert>
        ) : null}
        {result?.ok === true ? (
          <Alert ref={successRef} tone="info" id={successId} data-testid="contact-form-success">
            Thank you — we have received your interest and you will be welcome shortly.
            {result.welcomeDispatched
              ? ' A confirmation email was sent when outbound mail is configured.'
              : ' Our team will follow up using the details you provided.'}{' '}
            For hands-on evaluation with synthetic data, see{' '}
            <a href="/onboarding">school onboarding</a>.
          </Alert>
        ) : null}
        <div className="mkt-honeypot" aria-hidden="true">
          <label htmlFor="contact-company-web">Company website</label>
          <input
            id="contact-company-web"
            name={CONTACT_HONEYPOT_FIELD}
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </div>
        <TextField
          id="contact-name"
          label="Your name"
          value={name}
          onChange={(e) => setName(clampAsciiInput(e.target.value, 120))}
          autoComplete="name"
          required
          maxLength={120}
          aria-invalid={Boolean(fieldErrors?.name) || undefined}
          aria-describedby={
            fieldErrors?.name ? `${errorSummaryId} contact-form-help` : 'contact-form-help'
          }
        />
        <TextField
          id="contact-email"
          label="Work email"
          type="email"
          value={email}
          onChange={(e) => setEmail(clampAsciiInput(e.target.value, 254))}
          autoComplete="email"
          required
          maxLength={254}
          aria-invalid={Boolean(fieldErrors?.email) || undefined}
          aria-describedby={fieldErrors?.email ? errorSummaryId : undefined}
        />
        <TextField
          id="contact-org"
          label="School or organisation"
          value={organisation}
          onChange={(e) => setOrganisation(clampAsciiInput(e.target.value, 160))}
          autoComplete="organization"
          required
          maxLength={160}
          aria-invalid={Boolean(fieldErrors?.organisation) || undefined}
          aria-describedby={fieldErrors?.organisation ? errorSummaryId : undefined}
        />
        <div className="ms-field">
          <label className="ms-label" htmlFor="contact-message">
            Message
          </label>
          <textarea
            id="contact-message"
            className="ms-input mkt-textarea inquiry-studio-textarea"
            value={message}
            onChange={(e) => setMessage(clampAsciiInput(e.target.value, 2000))}
            required
            maxLength={2000}
            rows={6}
            aria-invalid={Boolean(fieldErrors?.message) || undefined}
            aria-describedby={fieldErrors?.message ? errorSummaryId : undefined}
          />
        </div>
        <Button type="submit" disabled={!hydrated || busy}>
          {busy ? 'Submitting…' : 'Submit inquiry'}
        </Button>
      </form>
    </div>
  );
}