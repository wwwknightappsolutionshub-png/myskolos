'use client';

import { FormEvent, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { sanitizeEmail, sanitizePhone, sanitizeText } from '@/lib/form-sanitize';

export type PaymentSetupState = {
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
  showToParents: boolean;
  businessName: string | null;
  requestBank: string | null;
  requestAccountNumber: string | null;
  requestAccountName: string | null;
  financeContact: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  requestStatus: 'not_submitted' | 'submitted';
  submittedAt: string | null;
  connected: boolean;
  connectionLabel: 'Card payments not set up' | 'Bank request submitted. Card payments are not live.';
  paystackSubaccountCode?: string | null;
  acceptPaystack?: boolean;
};

function digits10(value: string): string {
  return value.replace(/\D/g, '').slice(0, 10);
}

export function PaymentsSetupClient({
  canEdit,
  ownerEmail,
  initial,
}: {
  canEdit: boolean;
  ownerEmail: string;
  initial: PaymentSetupState;
}) {
  const [setup, setSetup] = useState(initial);
  const [bankName, setBankName] = useState(initial.bankName ?? '');
  const [accountName, setAccountName] = useState(initial.accountName ?? '');
  const [accountNumber, setAccountNumber] = useState(initial.accountNumber ?? '');
  const [showToParents, setShowToParents] = useState(initial.showToParents);
  const [businessName, setBusinessName] = useState(initial.businessName ?? '');
  const [requestBank, setRequestBank] = useState(initial.requestBank ?? '');
  const [requestAccountNumber, setRequestAccountNumber] = useState(
    initial.requestAccountNumber ?? '',
  );
  const [requestAccountName, setRequestAccountName] = useState(initial.requestAccountName ?? '');
  const [financeContact, setFinanceContact] = useState(initial.financeContact ?? '');
  const [contactEmail, setContactEmail] = useState(initial.contactEmail ?? ownerEmail);
  const [contactPhone, setContactPhone] = useState(initial.contactPhone ?? '');
  const [code, setCode] = useState(initial.paystackSubaccountCode ?? '');
  const [accept, setAccept] = useState(Boolean(initial.acceptPaystack));
  const [busy, setBusy] = useState<'bank' | 'request' | 'paystack' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const previewReady =
    showToParents &&
    sanitizeText(bankName, 120).length > 0 &&
    sanitizeText(accountName, 160).length > 0 &&
    digits10(accountNumber).length === 10;

  const parentPreview = useMemo(() => {
    if (!previewReady) {
      return 'Nothing yet — turn on the switch above to show transfer details to parents.';
    }
    return `${sanitizeText(bankName, 120)} · ${sanitizeText(accountName, 160)} · ${digits10(accountNumber)}`;
  }, [previewReady, bankName, accountName, accountNumber]);

  const parentTransferStat = useMemo(() => {
    if (!showToParents) return { value: 'Hidden', hint: 'Not shown in parent portal' };
    if (!previewReady) return { value: 'Incomplete', hint: 'Fill bank, name, and 10-digit number' };
    return { value: 'Visible', hint: 'Parents see transfer details on invoices' };
  }, [showToParents, previewReady]);

  const requestStat = useMemo(() => {
    if (setup.requestStatus === 'submitted') {
      const when = setup.submittedAt
        ? new Date(setup.submittedAt).toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          })
        : null;
      return { value: 'Submitted', hint: when ? `Sent ${when}` : 'Awaiting platform setup' };
    }
    return { value: 'Not sent', hint: 'Send the form when your settlement bank is ready' };
  }, [setup.requestStatus, setup.submittedAt]);

  const cardStat = useMemo(() => {
    if (setup.acceptPaystack && code.trim()) {
      return { value: 'On', hint: 'Recorded — live checkout follows assisted setup' };
    }
    if (code.trim()) return { value: 'Off', hint: 'Subaccount saved — turn on acceptance below' };
    return { value: 'Manual only', hint: 'Paste subaccount code when MySkolOS sends it' };
  }, [setup.acceptPaystack, code]);

  async function saveBank(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setError(null);
    setToast(null);
    setBusy('bank');
    try {
      const res = await browserApi('/school/payment-setup/bank', {
        method: 'PUT',
        body: JSON.stringify({
          bankName: sanitizeText(bankName, 120),
          accountName: sanitizeText(accountName, 160),
          accountNumber: digits10(accountNumber),
          showToParents,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | { setup?: PaymentSetupState; message?: string; code?: string }
        | null;
      if (!res.ok || !body?.setup) {
        throw new Error(body?.message || body?.code || 'Could not save bank details');
      }
      setSetup(body.setup);
      setToast('Bank transfer details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save bank details');
    } finally {
      setBusy(null);
    }
  }

  async function savePaystack() {
    if (!canEdit) return;
    setError(null);
    setToast(null);
    setBusy('paystack');
    try {
      const res = await browserApi('/school/payment-setup/paystack', {
        method: 'PUT',
        body: JSON.stringify({
          paystackSubaccountCode: code.trim() || null,
          acceptPaystack: accept && Boolean(code.trim()),
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | { setup?: PaymentSetupState; message?: string; code?: string }
        | null;
      if (!res.ok || !body?.setup) {
        throw new Error(body?.message || body?.code || 'Could not save Paystack details');
      }
      setSetup(body.setup);
      setCode(body.setup.paystackSubaccountCode ?? '');
      setAccept(Boolean(body.setup.acceptPaystack));
      setToast('Paystack details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Paystack details');
    } finally {
      setBusy(null);
    }
  }

  async function sendRequest(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setError(null);
    setToast(null);
    setBusy('request');
    try {
      const res = await browserApi('/school/payment-setup/request', {
        method: 'POST',
        body: JSON.stringify({
          bankName: sanitizeText(bankName, 120),
          accountName: sanitizeText(accountName, 160),
          accountNumber: digits10(accountNumber),
          showToParents,
          businessName: sanitizeText(businessName, 160),
          requestBank: sanitizeText(requestBank, 120),
          requestAccountNumber: digits10(requestAccountNumber),
          requestAccountName: sanitizeText(requestAccountName, 160),
          financeContact: sanitizeText(financeContact, 160),
          contactEmail: sanitizeEmail(contactEmail),
          contactPhone: sanitizePhone(contactPhone),
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | {
            setup?: PaymentSetupState;
            message?: string;
            code?: string;
            notifications?: { email?: string; whatsapp?: string };
          }
        | null;
      if (!res.ok || !body?.setup) {
        throw new Error(body?.message || body?.code || 'Could not submit Paystack setup request');
      }
      setSetup(body.setup);
      setToast(
        'Paystack setup request submitted. Confirmation sent to your registered email and WhatsApp number.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit Paystack setup request');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ms-mod ms-led ms-inv ms-paysetup">
      <div className="ms-fin-filters ms-paysetup-toolbar">
        <p
          className={`ms-paysetup-status${setup.acceptPaystack ? ' is-connected' : ''}`}
          role="status"
        >
          {setup.connectionLabel}
        </p>
        <div className="ms-fin-filters-end">
          <Link href="/app/fees" className="ms-led-primary">
            Accounts & Ledger
          </Link>
        </div>
      </div>

      {toast ? (
        <p className="ms-toast ms-toast--ok" role="status">
          {toast}
        </p>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {!canEdit ? (
        <Alert tone="info">Only the school owner can submit or change these details.</Alert>
      ) : null}

      <section className="ms-coa-summary ms-paysetup-summary" aria-label="Payments overview">
        <article className="ms-coa-stat">
          <span className="ms-coa-stat-label">Parent bank transfer</span>
          <span className="ms-coa-stat-value">{parentTransferStat.value}</span>
          <span className="ms-coa-stat-hint">{parentTransferStat.hint}</span>
        </article>
        <article className="ms-coa-stat">
          <span className="ms-coa-stat-label">Paystack setup request</span>
          <span className="ms-coa-stat-value">{requestStat.value}</span>
          <span className="ms-coa-stat-hint">{requestStat.hint}</span>
        </article>
        <article className="ms-coa-stat">
          <span className="ms-coa-stat-label">Card collection</span>
          <span className="ms-coa-stat-value">{cardStat.value}</span>
          <span className="ms-coa-stat-hint">{cardStat.hint}</span>
        </article>
      </section>

      <section className="ms-paysetup-block" aria-labelledby="pay-manual-heading">
        <header className="ms-paysetup-block-head">
          <h2 id="pay-manual-heading" className="ms-paysetup-block-title">
            Manual bank transfer
          </h2>
          <p className="ms-paysetup-block-lead">
            Account parents pay into when they skip card checkout. Separate from Paystack settlement
            details — usually the same bank account, but only these fields are shown to parents.
          </p>
        </header>
        <div className="ms-coa-layout ms-paysetup-layout">
          <form className="ms-led-dock ms-paysetup-dock" onSubmit={saveBank} id="pay-manual-form">
            <header className="ms-led-dock-head">
              <div>
                <h3>Transfer details</h3>
                <p className="ms-led-meta">Portal, dashboard, and fee reminders.</p>
              </div>
            </header>
            <div className="ms-led-dock-form">
              <TextField
                id="pay-bank-name"
                label="Bank name"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. Zenith Bank"
                maxLength={120}
                disabled={!canEdit || busy !== null}
                autoComplete="off"
              />
              <TextField
                id="pay-account-name"
                label="Account name"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="The name on the account"
                maxLength={160}
                disabled={!canEdit || busy !== null}
                autoComplete="off"
              />
              <TextField
                id="pay-account-number"
                label="Account number"
                value={accountNumber}
                onChange={(e) => setAccountNumber(digits10(e.target.value))}
                placeholder="10 digits"
                inputMode="numeric"
                maxLength={10}
                disabled={!canEdit || busy !== null}
                autoComplete="off"
                hint="Nigerian account numbers are exactly 10 digits. Check it carefully — a wrong number sends a parent's money to a stranger."
              />
              <label className="ms-paysetup-check">
                <input
                  type="checkbox"
                  checked={showToParents}
                  onChange={(e) => setShowToParents(e.target.checked)}
                  disabled={!canEdit || busy !== null}
                />
                <span>
                  <strong>Show these details to parents</strong>
                  <small>
                    Nothing is shown until this is on and all three fields are complete.
                  </small>
                </span>
              </label>
              {canEdit ? (
                <button className="ms-led-primary ms-paysetup-save" type="submit" disabled={busy !== null}>
                  {busy === 'bank' ? 'Saving…' : 'Save bank details'}
                </button>
              ) : null}
            </div>
          </form>

          <aside className="ms-led-board ms-paysetup-preview-board" aria-labelledby="pay-preview-heading">
            <header className="ms-led-board-head">
              <div>
                <h3 id="pay-preview-heading">What parents see</h3>
                <p className="ms-led-meta">Live preview of the transfer line on invoices.</p>
              </div>
              <span
                className={
                  previewReady
                    ? 'ms-sg-status ms-sg-status-ok'
                    : 'ms-sg-status ms-sg-status-pending'
                }
              >
                {previewReady ? 'Ready' : 'Incomplete'}
              </span>
            </header>
            <div className="ms-paysetup-preview ms-paysetup-preview--board">
              <p>{parentPreview}</p>
            </div>
            <ul className="ms-paysetup-notes">
              <li>Cash and POS recording in Accounts Hub are unaffected.</li>
              <li>Paystack settlement bank is configured in the request section below.</li>
            </ul>
          </aside>
        </div>
      </section>

      <section className="ms-paysetup-block" aria-labelledby="pay-request-heading">
        <header className="ms-paysetup-block-head">
          <h2 id="pay-request-heading" className="ms-paysetup-block-title">
            Request Paystack setup
          </h2>
          <p className="ms-paysetup-block-lead">
            We create the subaccount and return a code for the go-live panel. You cannot use a
            subaccount created in your own Paystack dashboard. Settlements go straight to your bank;
            MySkolOS does not hold fees.
          </p>
        </header>
        <form className="ms-led-board ms-paysetup-request-board" onSubmit={sendRequest}>
          <header className="ms-led-board-head">
            <div>
              <h3>Settlement &amp; contacts</h3>
              <p className="ms-led-meta">Sent once to platform operators — never shown to parents.</p>
            </div>
            {setup.requestStatus === 'submitted' ? (
              <span className="ms-coa-register-count">Request on file</span>
            ) : null}
          </header>
          <div className="ms-led-dock-form ms-paysetup-request-form">
            <TextField
              id="pay-business-name"
              label="Business name"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="name"
              maxLength={160}
              disabled={!canEdit || busy !== null}
              autoComplete="organization"
              hint="What parents see on the Paystack checkout page and on your settlement statements."
            />
            <div className="ms-paysetup-grid">
              <TextField
                id="pay-request-bank"
                label="Bank"
                value={requestBank}
                onChange={(e) => setRequestBank(e.target.value)}
                placeholder="e.g. GTBank"
                maxLength={120}
                disabled={!canEdit || busy !== null}
                autoComplete="off"
              />
              <TextField
                id="pay-request-account-number"
                label="Account number"
                value={requestAccountNumber}
                onChange={(e) => setRequestAccountNumber(digits10(e.target.value))}
                placeholder="10 digits"
                inputMode="numeric"
                maxLength={10}
                disabled={!canEdit || busy !== null}
                autoComplete="off"
              />
            </div>
            <TextField
              id="pay-request-account-name"
              label="Name on the account"
              value={requestAccountName}
              onChange={(e) => setRequestAccountName(e.target.value)}
              maxLength={160}
              disabled={!canEdit || busy !== null}
              autoComplete="off"
              hint="Paystack checks this against the bank. If it doesn't match exactly, setup fails — copy it from a bank statement rather than from memory."
            />
            <div className="ms-paysetup-grid3">
              <TextField
                id="pay-finance-contact"
                label="Finance contact"
                value={financeContact}
                onChange={(e) => setFinanceContact(e.target.value)}
                maxLength={160}
                disabled={!canEdit || busy !== null}
                autoComplete="name"
              />
              <TextField
                id="pay-contact-email"
                label="Contact email"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                maxLength={254}
                disabled={!canEdit || busy !== null}
                autoComplete="email"
              />
              <TextField
                id="pay-contact-phone"
                label="Contact phone"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                maxLength={40}
                disabled={!canEdit || busy !== null}
                autoComplete="tel"
              />
            </div>
            {canEdit ? (
              <button className="ms-led-primary ms-paysetup-save" type="submit" disabled={busy !== null}>
                {busy === 'request' ? 'Sending…' : 'Send request'}
              </button>
            ) : null}
          </div>
        </form>
      </section>

      <section className="ms-paysetup-block" aria-labelledby="pay-live-heading">
        <header className="ms-paysetup-block-head">
          <h2 id="pay-live-heading" className="ms-paysetup-block-title">
            Go live on cards
          </h2>
          <p className="ms-paysetup-block-lead">
            Paste the subaccount code from assisted setup, then record whether parents may pay by card.
            Live checkout still depends on platform completion — this stores your school&apos;s intent.
          </p>
        </header>
        <div className="ms-coa-layout ms-paysetup-layout">
          <section className="ms-led-dock ms-paysetup-dock" aria-labelledby="pay-code-heading">
            <header className="ms-led-dock-head">
              <div>
                <h3 id="pay-code-heading">Subaccount code</h3>
                <p className="ms-led-meta">Clearing the code turns acceptance off.</p>
              </div>
            </header>
            <div className="ms-led-dock-form">
              <TextField
                id="pay-subaccount"
                label="Subaccount code"
                value={code}
                onChange={(e) => setCode(e.target.value.trim())}
                placeholder="ACCT_xxxxxxxxxx"
                maxLength={40}
                disabled={!canEdit || busy !== null}
                autoComplete="off"
              />
            </div>
          </section>

          <section className="ms-led-board ms-paysetup-live-board" aria-labelledby="pay-accept-heading">
            <header className="ms-led-board-head">
              <div>
                <h3 id="pay-accept-heading">Accept Paystack payments</h3>
                <p className="ms-led-meta">
                  {accept && code
                    ? 'Recorded as on. Card collection still follows MySkolOS assisted setup.'
                    : 'Disabled — manual-only until a subaccount code is saved and enabled.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={accept && Boolean(code)}
                aria-labelledby="pay-accept-heading"
                className={`ms-ccpg-switch${accept && code ? ' is-on' : ''}`}
                disabled={!canEdit || busy !== null || !code}
                onClick={() => setAccept((v) => !v)}
              />
            </header>
            {canEdit ? (
              <div className="ms-paysetup-live-actions">
                <button
                  type="button"
                  className="ms-led-primary"
                  disabled={busy !== null}
                  onClick={() => void savePaystack()}
                >
                  {busy === 'paystack' ? 'Saving…' : 'Save Paystack settings'}
                </button>
              </div>
            ) : null}
          </section>
        </div>
      </section>
    </div>
  );
}
