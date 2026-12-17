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
  bachsDestinationAccountId?: string | null;
  bachsSplitMode?: 'platform_fee' | 'transfer_amount' | null;
  bachsTransferAmountKobo?: number | null;
  bachsPlatformFeeKobo?: number | null;
  flutterwaveSubaccountId?: string | null;
  flutterwavePlatformFeeKobo?: number | null;
  stripeConnectedAccountId?: string | null;
  stripePlatformFeeKobo?: number | null;
  nombaSubaccountId?: string | null;
  nombaPlatformFeeKobo?: number | null;
  gatewayProvider?: 'bachs' | 'flutterwave' | 'stripe' | 'nomba' | 'paystack' | 'manual';
  gatewayStatus?: 'not_configured' | 'test' | 'live';
  acceptOnlinePayments?: boolean;
  onlinePaymentsOptIn?: boolean;
  onlinePaymentsLabel?: string;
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
  const [bachsDest, setBachsDest] = useState(initial.bachsDestinationAccountId ?? '');
  const [bachsAccept, setBachsAccept] = useState(
    Boolean(initial.onlinePaymentsOptIn ?? initial.acceptOnlinePayments),
  );
  const [bachsSplitMode, setBachsSplitMode] = useState<
    '' | 'platform_fee' | 'transfer_amount'
  >(initial.bachsSplitMode ?? '');
  const [bachsTransferKobo, setBachsTransferKobo] = useState(
    initial.bachsTransferAmountKobo != null ? String(initial.bachsTransferAmountKobo) : '',
  );
  const [bachsPlatformFeeKobo, setBachsPlatformFeeKobo] = useState(
    initial.bachsPlatformFeeKobo != null ? String(initial.bachsPlatformFeeKobo) : '',
  );
  const [flwSubId, setFlwSubId] = useState(initial.flutterwaveSubaccountId ?? '');
  const [flwAccept, setFlwAccept] = useState(
    Boolean(initial.onlinePaymentsOptIn ?? initial.acceptOnlinePayments),
  );
  const [flwPlatformFeeKobo, setFlwPlatformFeeKobo] = useState(
    initial.flutterwavePlatformFeeKobo != null ? String(initial.flutterwavePlatformFeeKobo) : '',
  );
  const [stripeAcct, setStripeAcct] = useState(initial.stripeConnectedAccountId ?? '');
  const [stripeAccept, setStripeAccept] = useState(
    Boolean(initial.onlinePaymentsOptIn ?? initial.acceptOnlinePayments),
  );
  const [stripeFeeKobo, setStripeFeeKobo] = useState(
    initial.stripePlatformFeeKobo != null ? String(initial.stripePlatformFeeKobo) : '',
  );
  const [nombaSub, setNombaSub] = useState(initial.nombaSubaccountId ?? '');
  const [nombaAccept, setNombaAccept] = useState(
    Boolean(initial.onlinePaymentsOptIn ?? initial.acceptOnlinePayments),
  );
  const [nombaFeeKobo, setNombaFeeKobo] = useState(
    initial.nombaPlatformFeeKobo != null ? String(initial.nombaPlatformFeeKobo) : '',
  );
  const [busy, setBusy] = useState<
    'bank' | 'request' | 'paystack' | 'bachs' | 'flutterwave' | 'stripe' | 'nomba' | null
  >(null);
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
    if (setup.acceptOnlinePayments) {
      const mode = setup.gatewayStatus === 'live' ? 'Live' : 'Test';
      return { value: mode, hint: setup.onlinePaymentsLabel ?? 'Online checkout enabled' };
    }
    if (setup.gatewayStatus === 'not_configured' || !setup.acceptOnlinePayments) {
      return {
        value: 'Coming soon',
        hint:
          setup.onlinePaymentsLabel ??
          'Online card checkout is not configured yet. Bank request ≠ live card.',
      };
    }
    if (code.trim()) return { value: 'Off', hint: 'Subaccount saved — turn on acceptance below' };
    return { value: 'Coming soon', hint: 'Paste subaccount code when MySkolOS sends it' };
  }, [setup.acceptOnlinePayments, setup.gatewayStatus, setup.onlinePaymentsLabel, code]);

  const platformProvider = setup.gatewayProvider ?? 'manual';
  const usesBachs = platformProvider === 'bachs';
  const usesFlutterwave = platformProvider === 'flutterwave';
  const usesStripe = platformProvider === 'stripe';
  const usesNomba = platformProvider === 'nomba';
  const usesPaystackLegacy = platformProvider === 'paystack';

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

  async function saveBachs() {
    if (!canEdit) return;
    setError(null);
    setToast(null);
    setBusy('bachs');
    const dest = bachsDest.trim() || null;
    const splitMode = bachsSplitMode === '' ? null : bachsSplitMode;
    const transferKobo = bachsTransferKobo.trim() ? Number(bachsTransferKobo) : null;
    const feeKobo = bachsPlatformFeeKobo.trim() ? Number(bachsPlatformFeeKobo) : null;
    try {
      const res = await browserApi('/school/payment-setup/bachs', {
        method: 'PUT',
        body: JSON.stringify({
          bachsDestinationAccountId: dest,
          acceptOnlinePayments: bachsAccept && Boolean(dest),
          bachsSplitMode: splitMode,
          bachsTransferAmountKobo: splitMode === 'transfer_amount' ? transferKobo : null,
          bachsPlatformFeeKobo: splitMode === 'platform_fee' ? feeKobo : null,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | { setup?: PaymentSetupState; message?: string; code?: string }
        | null;
      if (!res.ok || !body?.setup) {
        throw new Error(body?.message || body?.code || 'Could not save Bachs connector');
      }
      setSetup(body.setup);
      setBachsDest(body.setup.bachsDestinationAccountId ?? '');
      setBachsAccept(Boolean(body.setup.onlinePaymentsOptIn));
      setBachsSplitMode(body.setup.bachsSplitMode ?? '');
      setBachsTransferKobo(
        body.setup.bachsTransferAmountKobo != null ? String(body.setup.bachsTransferAmountKobo) : '',
      );
      setBachsPlatformFeeKobo(
        body.setup.bachsPlatformFeeKobo != null ? String(body.setup.bachsPlatformFeeKobo) : '',
      );
      setToast('Bachs online payment settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Bachs connector');
    } finally {
      setBusy(null);
    }
  }

  async function saveStripe() {
    if (!canEdit) return;
    setError(null);
    setToast(null);
    setBusy('stripe');
    const acct = stripeAcct.trim() || null;
    const feeKobo = stripeFeeKobo.trim() ? Number(stripeFeeKobo) : null;
    try {
      const res = await browserApi('/school/payment-setup/stripe', {
        method: 'PUT',
        body: JSON.stringify({
          stripeConnectedAccountId: acct,
          acceptOnlinePayments: stripeAccept && Boolean(acct),
          stripePlatformFeeKobo: feeKobo,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | { setup?: PaymentSetupState; message?: string; code?: string }
        | null;
      if (!res.ok || !body?.setup) {
        throw new Error(body?.message || body?.code || 'Could not save Stripe connector');
      }
      setSetup(body.setup);
      setToast('Stripe online payment settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Stripe connector');
    } finally {
      setBusy(null);
    }
  }

  async function saveNomba() {
    if (!canEdit) return;
    setError(null);
    setToast(null);
    setBusy('nomba');
    const subId = nombaSub.trim() || null;
    const feeKobo = nombaFeeKobo.trim() ? Number(nombaFeeKobo) : null;
    try {
      const res = await browserApi('/school/payment-setup/nomba', {
        method: 'PUT',
        body: JSON.stringify({
          nombaSubaccountId: subId,
          acceptOnlinePayments: nombaAccept && Boolean(subId),
          nombaPlatformFeeKobo: feeKobo,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | { setup?: PaymentSetupState; message?: string; code?: string }
        | null;
      if (!res.ok || !body?.setup) {
        throw new Error(body?.message || body?.code || 'Could not save Nomba connector');
      }
      setSetup(body.setup);
      setToast('Nomba online payment settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Nomba connector');
    } finally {
      setBusy(null);
    }
  }

  async function saveFlutterwave() {
    if (!canEdit) return;
    setError(null);
    setToast(null);
    setBusy('flutterwave');
    const subId = flwSubId.trim() || null;
    const feeKobo = flwPlatformFeeKobo.trim() ? Number(flwPlatformFeeKobo) : null;
    try {
      const res = await browserApi('/school/payment-setup/flutterwave', {
        method: 'PUT',
        body: JSON.stringify({
          flutterwaveSubaccountId: subId,
          acceptOnlinePayments: flwAccept && Boolean(subId),
          flutterwavePlatformFeeKobo: feeKobo,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | { setup?: PaymentSetupState; message?: string; code?: string }
        | null;
      if (!res.ok || !body?.setup) {
        throw new Error(body?.message || body?.code || 'Could not save Flutterwave connector');
      }
      setSetup(body.setup);
      setFlwSubId(body.setup.flutterwaveSubaccountId ?? '');
      setFlwAccept(Boolean(body.setup.onlinePaymentsOptIn));
      setFlwPlatformFeeKobo(
        body.setup.flutterwavePlatformFeeKobo != null
          ? String(body.setup.flutterwavePlatformFeeKobo)
          : '',
      );
      setToast('Flutterwave online payment settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Flutterwave connector');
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
          className={`ms-paysetup-status${setup.acceptOnlinePayments ? ' is-connected' : ''}`}
          role="status"
        >
          {setup.acceptOnlinePayments
            ? (setup.onlinePaymentsLabel ?? setup.connectionLabel)
            : `${setup.connectionLabel} · ${setup.onlinePaymentsLabel ?? 'Coming soon'}`}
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
        {usesPaystackLegacy ? (
          <article className="ms-coa-stat">
            <span className="ms-coa-stat-label">Paystack setup request</span>
            <span className="ms-coa-stat-value">{requestStat.value}</span>
            <span className="ms-coa-stat-hint">{requestStat.hint}</span>
          </article>
        ) : null}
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
              {usesPaystackLegacy ? (
                <li>Paystack settlement bank is configured in the request section below.</li>
              ) : usesBachs ? (
                <li>Card checkout uses your Bachs destination account when enabled below.</li>
              ) : usesFlutterwave ? (
                <li>Card checkout uses your Flutterwave subaccount split when enabled below.</li>
              ) : usesStripe ? (
                <li>Card checkout uses your Stripe Connect account when enabled below.</li>
              ) : usesNomba ? (
                <li>Card checkout credits your Nomba sub-account when enabled below.</li>
              ) : null}
            </ul>
          </aside>
        </div>
      </section>

      {usesBachs ? (
        <section className="ms-paysetup-block" aria-labelledby="pay-bachs-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="pay-bachs-heading" className="ms-paysetup-block-title">
              Bachs card checkout
            </h2>
            <p className="ms-paysetup-block-lead">
              Paste the connected account id from your Bachs dashboard for destination settlements.
              MySkolOS holds platform API keys — you only configure where school fees land. Optional
              split fields follow Bachs docs (platform fee or fixed transfer amount in kobo).
            </p>
          </header>
          <div className="ms-coa-layout ms-paysetup-layout">
            <section className="ms-led-dock ms-paysetup-dock" aria-labelledby="pay-bachs-dest-heading">
              <header className="ms-led-dock-head">
                <div>
                  <h3 id="pay-bachs-dest-heading">Destination account</h3>
                  <p className="ms-led-meta">Required before parents can pay by card.</p>
                </div>
              </header>
              <div className="ms-led-dock-form">
                <TextField
                  id="pay-bachs-dest"
                  label="Bachs account id"
                  value={bachsDest}
                  onChange={(e) => setBachsDest(e.target.value.trim())}
                  placeholder="acct_xxxxxxxx"
                  maxLength={80}
                  disabled={!canEdit || busy !== null}
                  autoComplete="off"
                  hint="From Bachs dashboard — usually starts with acct_"
                />
                <label className="ms-paysetup-check">
                  <span>
                    <strong>Optional split</strong>
                    <small>Leave empty for full settlement to the destination account.</small>
                  </span>
                </label>
                <label className="ms-paysetup-check">
                  <select
                    id="pay-bachs-split"
                    value={bachsSplitMode}
                    onChange={(e) =>
                      setBachsSplitMode(e.target.value as '' | 'platform_fee' | 'transfer_amount')
                    }
                    disabled={!canEdit || busy !== null}
                  >
                    <option value="">No split override</option>
                    <option value="platform_fee">Platform fee (kobo)</option>
                    <option value="transfer_amount">Fixed transfer amount (kobo)</option>
                  </select>
                </label>
                {bachsSplitMode === 'platform_fee' ? (
                  <TextField
                    id="pay-bachs-fee-kobo"
                    label="Platform fee (kobo)"
                    value={bachsPlatformFeeKobo}
                    onChange={(e) => setBachsPlatformFeeKobo(e.target.value.replace(/\D/g, ''))}
                    inputMode="numeric"
                    maxLength={12}
                    disabled={!canEdit || busy !== null}
                    autoComplete="off"
                  />
                ) : null}
                {bachsSplitMode === 'transfer_amount' ? (
                  <TextField
                    id="pay-bachs-transfer-kobo"
                    label="Transfer amount (kobo)"
                    value={bachsTransferKobo}
                    onChange={(e) => setBachsTransferKobo(e.target.value.replace(/\D/g, ''))}
                    inputMode="numeric"
                    maxLength={12}
                    disabled={!canEdit || busy !== null}
                    autoComplete="off"
                  />
                ) : null}
              </div>
            </section>
            <section className="ms-led-board ms-paysetup-live-board" aria-labelledby="pay-bachs-accept-heading">
              <header className="ms-led-board-head">
                <div>
                  <h3 id="pay-bachs-accept-heading">Accept online payments from parents</h3>
                  <p className="ms-led-meta">
                    {bachsAccept && bachsDest.trim()
                      ? 'Recorded as on. Checkout still requires platform Bachs keys in test or live mode.'
                      : 'Turn on after the destination account is saved.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={bachsAccept && Boolean(bachsDest.trim())}
                  aria-labelledby="pay-bachs-accept-heading"
                  className={`ms-ccpg-switch${bachsAccept && bachsDest.trim() ? ' is-on' : ''}`}
                  disabled={!canEdit || busy !== null || !bachsDest.trim()}
                  onClick={() => setBachsAccept((v) => !v)}
                />
              </header>
              {canEdit ? (
                <div className="ms-paysetup-live-actions">
                  <button
                    type="button"
                    className="ms-led-primary"
                    disabled={busy !== null}
                    onClick={() => void saveBachs()}
                  >
                    {busy === 'bachs' ? 'Saving…' : 'Save Bachs settings'}
                  </button>
                </div>
              ) : null}
            </section>
          </div>
        </section>
      ) : null}

      {usesFlutterwave ? (
        <section className="ms-paysetup-block" aria-labelledby="pay-flw-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="pay-flw-heading" className="ms-paysetup-block-title">
              Flutterwave card checkout
            </h2>
            <p className="ms-paysetup-block-lead">
              Paste the collection subaccount id (RS_…) from your Flutterwave dashboard. MySkolOS holds
              platform API keys — you only configure where school fees settle. Optional platform fee
              uses Flutterwave flat_subaccount split (kobo).
            </p>
          </header>
          <div className="ms-coa-layout ms-paysetup-layout">
            <section
              className="ms-led-dock ms-paysetup-dock"
              aria-labelledby="pay-flw-sub-heading"
            >
              <header className="ms-led-dock-head">
                <div>
                  <h3 id="pay-flw-sub-heading">Subaccount</h3>
                  <p className="ms-led-meta">Required before parents can pay by card.</p>
                </div>
              </header>
              <div className="ms-led-dock-form">
                <TextField
                  id="pay-flw-sub"
                  label="Flutterwave subaccount id"
                  value={flwSubId}
                  onChange={(e) => setFlwSubId(e.target.value.trim())}
                  placeholder="RS_xxxxxxxx"
                  maxLength={80}
                  disabled={!canEdit || busy !== null}
                  autoComplete="off"
                  hint="From Flutterwave dashboard — usually starts with RS_"
                />
                <TextField
                  id="pay-flw-fee-kobo"
                  label="Optional platform fee (kobo)"
                  value={flwPlatformFeeKobo}
                  onChange={(e) => setFlwPlatformFeeKobo(e.target.value.replace(/\D/g, ''))}
                  inputMode="numeric"
                  maxLength={12}
                  disabled={!canEdit || busy !== null}
                  autoComplete="off"
                  hint="Leave empty for full settlement to the subaccount"
                />
              </div>
            </section>
            <section
              className="ms-led-board ms-paysetup-live-board"
              aria-labelledby="pay-flw-accept-heading"
            >
              <header className="ms-led-board-head">
                <div>
                  <h3 id="pay-flw-accept-heading">Accept online payments from parents</h3>
                  <p className="ms-led-meta">
                    {flwAccept && flwSubId.trim()
                      ? 'Recorded as on. Checkout still requires platform Flutterwave keys in test or live mode.'
                      : 'Turn on after the subaccount is saved.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={flwAccept && Boolean(flwSubId.trim())}
                  aria-labelledby="pay-flw-accept-heading"
                  className={`ms-ccpg-switch${flwAccept && flwSubId.trim() ? ' is-on' : ''}`}
                  disabled={!canEdit || busy !== null || !flwSubId.trim()}
                  onClick={() => setFlwAccept((v) => !v)}
                />
              </header>
              {canEdit ? (
                <div className="ms-paysetup-live-actions">
                  <button
                    type="button"
                    className="ms-led-primary"
                    disabled={busy !== null}
                    onClick={() => void saveFlutterwave()}
                  >
                    {busy === 'flutterwave' ? 'Saving…' : 'Save Flutterwave settings'}
                  </button>
                </div>
              ) : null}
            </section>
          </div>
        </section>
      ) : null}

      {usesStripe ? (
        <section className="ms-paysetup-block" aria-labelledby="pay-stripe-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="pay-stripe-heading" className="ms-paysetup-block-title">
              Stripe card checkout
            </h2>
            <p className="ms-paysetup-block-lead">
              Paste the Stripe Connect connected account id (acct_…). Platform holds the secret key;
              optional platform fee uses application_fee_amount (kobo).
            </p>
          </header>
          <div className="ms-led-dock-form ms-paysetup-dock">
            <TextField
              id="pay-stripe-acct"
              label="Connected account id"
              value={stripeAcct}
              onChange={(e) => setStripeAcct(e.target.value.trim())}
              placeholder="acct_xxxxxxxx"
              maxLength={80}
              disabled={!canEdit || busy !== null}
              autoComplete="off"
            />
            <TextField
              id="pay-stripe-fee"
              label="Optional platform fee (kobo)"
              value={stripeFeeKobo}
              onChange={(e) => setStripeFeeKobo(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              maxLength={12}
              disabled={!canEdit || busy !== null}
              autoComplete="off"
            />
            <label className="ms-paysetup-check">
              <button
                type="button"
                role="switch"
                aria-checked={stripeAccept && Boolean(stripeAcct.trim())}
                className={`ms-ccpg-switch${stripeAccept && stripeAcct.trim() ? ' is-on' : ''}`}
                disabled={!canEdit || busy !== null || !stripeAcct.trim()}
                onClick={() => setStripeAccept((v) => !v)}
              />
              <span>Accept online payments from parents</span>
            </label>
            {canEdit ? (
              <button
                type="button"
                className="ms-led-primary"
                disabled={busy !== null}
                onClick={() => void saveStripe()}
              >
                {busy === 'stripe' ? 'Saving…' : 'Save Stripe settings'}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {usesNomba ? (
        <section className="ms-paysetup-block" aria-labelledby="pay-nomba-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="pay-nomba-heading" className="ms-paysetup-block-title">
              Nomba card checkout
            </h2>
            <p className="ms-paysetup-block-lead">
              Paste the Nomba sub-account UUID to credit on checkout (order.accountId). Platform
              stores client credentials; optional split fee in kobo when configured.
            </p>
          </header>
          <div className="ms-led-dock-form ms-paysetup-dock">
            <TextField
              id="pay-nomba-sub"
              label="Nomba sub-account id"
              value={nombaSub}
              onChange={(e) => setNombaSub(e.target.value.trim())}
              placeholder="uuid"
              maxLength={80}
              disabled={!canEdit || busy !== null}
              autoComplete="off"
            />
            <TextField
              id="pay-nomba-fee"
              label="Optional platform fee (kobo)"
              value={nombaFeeKobo}
              onChange={(e) => setNombaFeeKobo(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              maxLength={12}
              disabled={!canEdit || busy !== null}
              autoComplete="off"
            />
            <label className="ms-paysetup-check">
              <button
                type="button"
                role="switch"
                aria-checked={nombaAccept && Boolean(nombaSub.trim())}
                className={`ms-ccpg-switch${nombaAccept && nombaSub.trim() ? ' is-on' : ''}`}
                disabled={!canEdit || busy !== null || !nombaSub.trim()}
                onClick={() => setNombaAccept((v) => !v)}
              />
              <span>Accept online payments from parents</span>
            </label>
            {canEdit ? (
              <button
                type="button"
                className="ms-led-primary"
                disabled={busy !== null}
                onClick={() => void saveNomba()}
              >
                {busy === 'nomba' ? 'Saving…' : 'Save Nomba settings'}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {usesPaystackLegacy ? (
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
      ) : null}

      {usesPaystackLegacy ? (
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
      ) : null}
    </div>
  );
}
