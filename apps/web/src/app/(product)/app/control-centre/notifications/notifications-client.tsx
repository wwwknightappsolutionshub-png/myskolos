'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard, CtrlPage, CtrlToggle, patchControl } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

type SchoolQuietHours = {
  enabled: boolean;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  inQuietHoursNow?: boolean;
};

type ChannelRow = { channel: string; statusLabel: string; whatsappNumberMasked: string | null };

const CHANNEL_NAME: Record<string, string> = {
  email: 'Email',
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  web_push: 'Web Push',
};

export function NotificationsClient({ data }: { data: ControlBundle }) {
  const [email, setEmail] = useState(data.settings.notifyEmail);
  const [sms, setSms] = useState(data.settings.notifySms);
  const [push, setPush] = useState(data.settings.notifyPush);
  const [whatsapp, setWhatsapp] = useState(Boolean(data.settings.whatsappSchoolEnabled));
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [numberOnFile, setNumberOnFile] = useState<string | null>(null);
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [sender, setSender] = useState(data.settings.smsSenderName ?? '');
  const [status, setStatus] = useState(data.settings.smsSenderStatus);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [qh, setQh] = useState<SchoolQuietHours | null>(null);
  const [qhEnabled, setQhEnabled] = useState(true);
  const [qhStart, setQhStart] = useState('21:00');
  const [qhEnd, setQhEnd] = useState('06:00');
  const [qhLoaded, setQhLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await browserApi('/school/control-centre/quiet-hours', { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Unable to load quiet hours.');
        return;
      }
      const data = (await res.json()) as SchoolQuietHours;
      setQh(data);
      setQhEnabled(data.enabled);
      setQhStart(data.startsAt.slice(0, 5));
      setQhEnd(data.endsAt.slice(0, 5));
      setQhLoaded(true);
    })();
    void loadChannels();
  }, []);

  async function loadChannels(): Promise<void> {
    const res = await browserApi('/school/control-centre/channels', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { channels?: ChannelRow[] };
    setChannels(body.channels ?? []);
    const wa = body.channels?.find((row) => row.channel === 'whatsapp');
    setNumberOnFile(wa?.whatsappNumberMasked ?? null);
  }

  async function saveQuietHours() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await browserApi('/school/control-centre/quiet-hours', {
        method: 'PATCH',
        body: JSON.stringify({ enabled: qhEnabled, startsAt: qhStart, endsAt: qhEnd }),
      });
      const body = (await res.json()) as SchoolQuietHours & { message?: string; code?: string };
      if (!res.ok) {
        setError(body.message || body.code || 'Could not save quiet hours');
        return;
      }
      setQh(body);
      setQhEnabled(body.enabled);
      setQhStart(body.startsAt.slice(0, 5));
      setQhEnd(body.endsAt.slice(0, 5));
      setOk('School quiet hours saved. They apply until you change them.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save quiet hours');
    } finally {
      setBusy(false);
    }
  }

  async function saveChannels() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const typedNumber = whatsappNumber.trim();
      await patchControl({
        notifyEmail: email,
        notifySms: sms,
        notifyPush: push,
        whatsappSchoolEnabled: whatsapp,
        whatsappNumber: typedNumber.startsWith('+') ? typedNumber : undefined,
      });
      setWhatsappNumber('');
      await loadChannels();
      setOk(
        typedNumber.startsWith('+')
          ? 'Saved. A new WhatsApp number stays pending until a named provider verifies it.'
          : 'Saved.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  async function askName() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await patchControl({ smsSenderName: sender.trim() || null, requestSmsSender: true });
      setStatus('requested');
      setOk('Request saved. MySkolOS will review the sender name.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <CtrlPage
      title="Notifications"
      detail="Choose which channels MySkolOS uses to reach guardians — portal invitations and fee reminders both respect these settings."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <CtrlCard>
        <strong>Service status</strong>
        <p className="ms-ccpg-muted">
          A channel is available only when the platform has it on, the platform has it on for this school,
          and this school has it on. No email, SMS, WhatsApp, or Web Push vendor is approved yet, so none
          of these show as connected.
        </p>
        {channels.length === 0 ? (
          <p className="ms-ccpg-muted">Loading status…</p>
        ) : (
          <ul>
            {channels.map((row) => (
              <li key={row.channel}>
                {CHANNEL_NAME[row.channel] ?? row.channel}: {row.statusLabel}
                {row.whatsappNumberMasked ? ` (${row.whatsappNumberMasked})` : ''}
              </li>
            ))}
          </ul>
        )}
      </CtrlCard>
      <CtrlCard>
        <strong>Quiet hours</strong>
        <p className="ms-ccpg-muted">
          School default for in-app inbox visibility, lock-screen push enqueue, and family announcement
          email. Notices created during this window wait until {qhEnd || '06:00'} {qh?.timeZone ?? 'Africa/Lagos'} —
          they are not discarded. Urgent announcements from a school owner skip the wait and are audited.
          Password-reset and sign-in email is never delayed. Time zone is Africa/Lagos (no daylight-saving).
          Unsaved times are not active.
        </p>
        {!qhLoaded ? (
          <p className="ms-ccpg-muted">Loading saved quiet hours…</p>
        ) : (
          <>
            <div className="ms-ccpg-row">
              <div>
                <strong>Use quiet hours</strong>
                <p className="ms-ccpg-muted">
                  {qh?.inQuietHoursNow
                    ? 'The saved school window is in effect now.'
                    : 'The saved school window is not in effect now.'}
                </p>
              </div>
              <CtrlToggle on={qhEnabled} onChange={setQhEnabled} label="Quiet hours" />
            </div>
            <label className="ms-ccpg-label">
              Starts
              <input type="time" value={qhStart} onChange={(e) => setQhStart(e.target.value)} />
            </label>
            <label className="ms-ccpg-label">
              Ends
              <input type="time" value={qhEnd} onChange={(e) => setQhEnd(e.target.value)} />
            </label>
            <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void saveQuietHours()}>
              Save quiet hours
            </button>
          </>
        )}
      </CtrlCard>
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>Email</strong>
            <p className="ms-ccpg-muted">Send via MySkolOS email.</p>
          </div>
          <CtrlToggle on={email} onChange={setEmail} label="Email" />
        </div>
      </CtrlCard>
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>SMS</strong>
            <p className="ms-ccpg-muted">Send via MySkolOS SMS. Costs money per message — off by default.</p>
          </div>
          <CtrlToggle on={sms} onChange={setSms} label="SMS" />
        </div>
      </CtrlCard>
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>Web Push</strong>
            <p className="ms-ccpg-muted">
              This school&apos;s switch. It does nothing while the platform has Web Push off or no vendor is approved.
            </p>
          </div>
          <CtrlToggle on={push} onChange={setPush} label="Web Push" />
        </div>
      </CtrlCard>
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>WhatsApp</strong>
            <p className="ms-ccpg-muted">
              This school&apos;s switch. The provider and its credentials stay with the platform owner.
            </p>
          </div>
          <CtrlToggle on={whatsapp} onChange={setWhatsapp} label="WhatsApp" />
        </div>
        <label className="ms-ccpg-label">
          School WhatsApp number
          <input
            value={whatsappNumber}
            onChange={(e) => setWhatsappNumber(e.target.value)}
            placeholder="+234…"
            maxLength={20}
            autoComplete="off"
          />
        </label>
        <p className="ms-ccpg-muted">
          {numberOnFile
            ? `Number on file: ${numberOnFile}. Leave this box empty to keep it.`
            : 'No WhatsApp number is on file.'}{' '}
          A changed number must be verified by the provider. Another school cannot use the same number.
        </p>
      </CtrlCard>
      <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void saveChannels()}>
        Save
      </button>
      <CtrlCard>
        <strong>SMS sender name</strong>
        <p className="ms-ccpg-muted">
          Parents see this as the sender of your SMS instead of “MySkolOS”.
          {status === 'requested' ? ' A name request is already on file.' : ''}
        </p>
        <label className="ms-ccpg-label">
          Name to send as
          <div className="ms-ccpg-inline">
            <input
              value={sender}
              onChange={(e) => setSender(e.target.value.toUpperCase())}
              maxLength={11}
              placeholder="e.g. VIRGOFIDEL"
            />
            <button type="button" className="ms-led-secondary" disabled={busy} onClick={() => void askName()}>
              Ask for this name
            </button>
          </div>
        </label>
        <p className="ms-ccpg-muted">3 to 11 letters and numbers, with at least one letter and no spaces.</p>
      </CtrlCard>
    </CtrlPage>
  );
}
