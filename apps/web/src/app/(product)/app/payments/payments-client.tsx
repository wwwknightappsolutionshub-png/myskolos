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
  connectionLabel: 'Card payments not set up' | 'Successfully connected';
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
      <div className="ms-fin-filters">
        <p className={`ms-paysetup-status${setup.connected ? ' is-connected' : ''}`}>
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

      <form className="ms-led-board ms-paysetup-card" onSubmit={saveBank}>
        <div className="ms-led-board-head">
          <div>
            <h2>Bank transfer details</h2>
            <p className="ms-led-meta">
              The account parents transfer into when they would rather not pay by card. Shown to
              parents in the parent portal beside any unpaid invoice, on your finance dashboard, and
              in fee reminders.{' '}
              <strong>
                This is separate from the Paystack details below — those are sent to us once to
                create your subaccount and are never shown to parents, while these are displayed.
                They are usually the same account.
              </strong>
            </p>
          </div>
        </div>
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
                In the parent portal and in payment reminders. Nothing is shown until you turn this
                on and all three fields are filled in.
              </small>
            </span>
          </label>
          <div className="ms-paysetup-preview">
            <span>What parents see</span>
            <p>{parentPreview}</p>
          </div>
          {canEdit ? (
            <div className="ms-led-modal-actions">
              <button className="ms-led-primary" type="submit" disabled={busy !== null}>
                {busy === 'bank' ? 'Saving…' : 'Save bank details'}
              </button>
            </div>
          ) : null}
        </div>
      </form>

      <form className="ms-led-board ms-paysetup-card" onSubmit={sendRequest}>
        <div className="ms-led-board-head">
          <div>
            <h2>Request Paystack setup</h2>
            <p className="ms-led-meta">
              We create the Paystack subaccount for you and send back a code to paste below. You
              can&apos;t create one yourself — a subaccount made in your own Paystack dashboard
              won&apos;t work with MySkolOS. Money settles from Paystack straight to your bank
              account; it never passes through us, and we take no cut.
            </p>
          </div>
        </div>
        <div className="ms-led-dock-form">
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
            <div className="ms-led-modal-actions">
              <button className="ms-led-primary" type="submit" disabled={busy !== null}>
                {busy === 'request' ? 'Sending…' : 'Send request'}
              </button>
            </div>
          ) : null}
        </div>
      </form>

      <section className="ms-led-board ms-paysetup-card">
        <div className="ms-led-board-head">
          <div>
            <h2>Paystack subaccount code</h2>
            <p className="ms-led-meta">
              Managed by assisted setup. Changing or clearing this code turns the accept switch off.
              Live card collection still waits on MySkolOS completing setup — this records the code
              they send you.
            </p>
          </div>
        </div>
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
      <section className="ms-led-board ms-paysetup-card">
        <div className="ms-ccpg-row">
          <div>
            <strong>Accept Paystack payments</strong>
            <p className="ms-led-meta">
              {accept && code
                ? 'Recorded as on. Card collection still follows MySkolOS assisted setup.'
                : 'Disabled — manual-only (requires a subaccount code above)'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={accept && Boolean(code)}
            className={`ms-ccpg-switch${accept && code ? ' is-on' : ''}`}
            disabled={!canEdit || busy !== null || !code}
            onClick={() => setAccept((v) => !v)}
          />
        </div>
      </section>
      {canEdit ? (
        <button
          type="button"
          className="ms-led-primary"
          disabled={busy !== null}
          onClick={() => void savePaystack()}
        >
          {busy === 'paystack' ? 'Saving…' : 'Save'}
        </button>
      ) : null}
    </div>
  );
}
