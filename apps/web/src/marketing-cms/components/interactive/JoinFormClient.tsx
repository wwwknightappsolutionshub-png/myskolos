'use client';

import React, { FormEvent, useState } from 'react';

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
  const [feedback, setFeedback] = useState('');

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const email = form.elements.namedItem('email') as HTMLInputElement | null;
    if (!email?.checkValidity()) {
      setFeedback('Enter a valid school email to join early access.');
      email?.focus();
      return;
    }
    setFeedback('Thanks — you’re on the early-access list (local confirmation only).');
    form.reset();
  };

  return (
    <div className="join-panel">
      <h3 className="display on-dark join-panel-title">{panelTitle}</h3>
      {panelCopy ? <p className="join-copy">{panelCopy}</p> : null}
      <form className="join-form" onSubmit={onSubmit} noValidate>
        <label className="sr-only" htmlFor="mkt-email">
          Email address
        </label>
        <input id="mkt-email" name="email" type="email" autoComplete="email" required placeholder="you@yourschool.com" />
        <label className="sr-only" htmlFor="mkt-whatsapp">
          WhatsApp number (optional)
        </label>
        <input id="mkt-whatsapp" name="whatsapp" type="tel" autoComplete="tel" placeholder="e.g. 08012345678" />
        <button className="btn btn-light btn-wide" type="submit">
          {submitLabel || 'Join early access'} <span aria-hidden="true">→</span>
        </button>
        {formNote ? <p className="form-note">{formNote}</p> : null}
        {feedback ? (
          <p className="form-feedback" role="status" aria-live="polite">
            {feedback}
          </p>
        ) : null}
      </form>
    </div>
  );
}
