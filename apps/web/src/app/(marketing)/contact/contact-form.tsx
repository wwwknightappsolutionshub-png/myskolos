'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { CONTACT_HONEYPOT_FIELD } from '@/lib/marketing-contact-honeypot';
import { clampAsciiInput } from '@/lib/marketing-form-input';
import { OperatorInquiryChat } from '@/marketing-cms/components/interactive/OperatorInquiryChat';

type SubmitResult =
  | { ok: true; code: 'ACCEPTED'; welcomeDispatched?: boolean }
  | { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };

export function ContactForm() {
  const feedbackId = useId();
  const errorRef = useRef<HTMLDivElement | null>(null);
  const successRef = useRef<HTMLDivElement | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [mountedAt] = useState(() => Date.now());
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
    if (Date.now() - mountedAt < 2500) {
      setResult({
        ok: false,
        code: 'TOO_FAST',
        message: 'Please review your message before submitting.',
      });
      return;
    }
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
      <OperatorInquiryChat />
      <form
        className="inquiry-studio-form"
        onSubmit={onSubmit}
        noValidate
        data-hydrated={hydrated ? 'true' : 'false'}
        data-testid="marketing-contact-form"
        aria-describedby="contact-form-help"
      >
        <h3 className="inquiry-form-title">Send your inquiry</h3>
        <p id="contact-form-help" className="inquiry-studio-help">
          ASCII-only fields, server validation, honeypot, origin checks and rate limits on production
          hosts. Do not include pupil names, marks, fees or school records.
        </p>
        {result?.ok === false ? (
          <div
            ref={errorRef}
            tabIndex={-1}
            className="inquiry-alert inquiry-alert--error"
            id={errorSummaryId}
            data-testid="contact-form-error"
            role="alert"
          >
            <strong>Unable to submit inquiry.</strong> {result.message}
            {fieldErrors
              ? Object.values(fieldErrors).map((err) => (
                  <span key={err} className="inquiry-alert-line">
                    {err}
                  </span>
                ))
              : null}
          </div>
        ) : null}
        {result?.ok === true ? (
          <div
            ref={successRef}
            tabIndex={-1}
            className="inquiry-alert inquiry-alert--success"
            id={successId}
            data-testid="contact-form-success"
            role="status"
          >
            Thank you — we have received your interest and you will be welcome shortly.
            {result.welcomeDispatched
              ? ' A confirmation email was sent when outbound mail is configured.'
              : ' Our team will follow up using the details you provided.'}
          </div>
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
        <label className="inquiry-field">
          <span className="inquiry-label">Your name</span>
          <input
            id="contact-name"
            value={name}
            onChange={(e) => setName(clampAsciiInput(e.target.value, 120))}
            autoComplete="name"
            required
            maxLength={120}
            aria-invalid={Boolean(fieldErrors?.name) || undefined}
          />
        </label>
        <label className="inquiry-field">
          <span className="inquiry-label">Work email</span>
          <input
            id="contact-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(clampAsciiInput(e.target.value, 254))}
            autoComplete="email"
            required
            maxLength={254}
            aria-invalid={Boolean(fieldErrors?.email) || undefined}
          />
        </label>
        <label className="inquiry-field">
          <span className="inquiry-label">School or organisation</span>
          <input
            id="contact-org"
            value={organisation}
            onChange={(e) => setOrganisation(clampAsciiInput(e.target.value, 160))}
            autoComplete="organization"
            required
            maxLength={160}
            aria-invalid={Boolean(fieldErrors?.organisation) || undefined}
          />
        </label>
        <label className="inquiry-field">
          <span className="inquiry-label">Message</span>
          <textarea
            id="contact-message"
            className="inquiry-textarea"
            value={message}
            onChange={(e) => setMessage(clampAsciiInput(e.target.value, 2000))}
            required
            maxLength={2000}
            rows={6}
            aria-invalid={Boolean(fieldErrors?.message) || undefined}
          />
        </label>
        <button type="submit" className="btn btn-action inquiry-submit" disabled={!hydrated || busy}>
          {busy ? 'Submitting…' : 'Submit inquiry'}
        </button>
      </form>
    </div>
  );
}