'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { SmsOutboxPanel } from './sms-outbox-panel';
import { PushOutboxPanel } from './push-outbox-panel';
import { PlatformDeskDisclosure } from '../platform-desk';

type Settings = {
  smsAdapter: string;
  smsPlatformEnabled: boolean;
  smsSenderId: string | null;
  smsAccountSidConfigured: boolean;
  smsAuthSecretConfigured: boolean;
  smsCustomUrl: string | null;
  smsCustomSecretConfigured: boolean;
  waPlatformEnabled: boolean;
  waCustomUrl: string | null;
  waCustomSecretConfigured: boolean;
  pushAdapter: string;
  pushPlatformEnabled: boolean;
  vapidPublicKey: string | null;
  vapidPrivateConfigured: boolean;
  vapidSubject: string | null;
};

type TenantFlag = {
  tenantId: string;
  slug: string;
  displayName: string;
  smsEnabled: boolean;
  whatsappEnabled: boolean;
  emailAllowed: boolean;
  webPushAllowed: boolean;
  planCode: string | null;
  planSmsEnabled: boolean;
  planWhatsappEnabled: boolean;
};

export function ChannelProvisionPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tenants, setTenants] = useState<TenantFlag[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  async function reload() {
    const [s, t] = await Promise.all([
      browserApi('/platform/messaging-settings', { method: 'GET', csrf: false }),
      browserApi('/platform/messaging-tenants', { method: 'GET', csrf: false }),
    ]);
    if (!s.ok || !t.ok) {
      setError('Unable to load messaging provision.');
      return;
    }
    setSettings((await s.json()) as Settings);
    const body = (await t.json()) as { tenants: TenantFlag[] };
    setTenants(body.tenants ?? []);
  }

  useEffect(() => {
    void reload();
  }, []);

  async function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      smsAdapter: fd.get('smsAdapter'),
      smsPlatformEnabled: fd.get('smsPlatformEnabled') === 'on',
      smsSenderId: fd.get('smsSenderId') || null,
      smsCustomUrl: fd.get('smsCustomUrl') || null,
      waPlatformEnabled: fd.get('waPlatformEnabled') === 'on',
      waCustomUrl: fd.get('waCustomUrl') || null,
      pushAdapter: fd.get('pushAdapter'),
      pushPlatformEnabled: fd.get('pushPlatformEnabled') === 'on',
      vapidPublicKey: fd.get('vapidPublicKey') || null,
      vapidSubject: fd.get('vapidSubject') || null,
    };
    const sid = String(fd.get('smsAccountSidSecretRef') ?? '').trim();
    const auth = String(fd.get('smsAuthSecretRef') ?? '').trim();
    const smsSecret = String(fd.get('smsCustomSecretRef') ?? '').trim();
    const waSecret = String(fd.get('waCustomSecretRef') ?? '').trim();
    const vapidPriv = String(fd.get('vapidPrivateSecretRef') ?? '').trim();
    if (sid) body.smsAccountSidSecretRef = sid;
    if (auth) body.smsAuthSecretRef = auth;
    if (smsSecret) body.smsCustomSecretRef = smsSecret;
    if (waSecret) body.waCustomSecretRef = waSecret;
    if (vapidPriv) body.vapidPrivateSecretRef = vapidPriv;
    const res = await browserApi('/platform/messaging-settings', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = (await res.json()) as { message?: string };
      setError(err.message ?? 'Save failed');
      return;
    }
    setStatus('Messaging provision saved. Secrets are not shown again.');
    await reload();
  }

  async function toggleTenant(
    tenantId: string,
    field: 'smsEnabled' | 'whatsappEnabled' | 'emailAllowed' | 'webPushAllowed',
    value: boolean,
  ) {
    const res = await browserApi(`/platform/messaging-tenants/${tenantId}`, {
      method: 'POST',
      body: JSON.stringify({ [field]: value }),
    });
    if (!res.ok) {
      const err = (await res.json()) as { message?: string };
      setError(err.message ?? 'Could not update school flags');
      return;
    }
    await reload();
  }

  return (
    <section className="ms-desk-panel">
      <header className="ms-desk-panel-head">
          <h2>SMS, WhatsApp & Web Push provision</h2>
        <p>
          One platform config for all schools. Lab outbox writes files; Twilio, custom HTTP, and Web
          Push stay generic adapters (OD-09 — no FCM/OneSignal named here). Secret refs (env: / file:)
          are encrypted at rest and never echoed. SMS/WhatsApp availability is gated by package flags
          and per-school switches.
        </p>
      </header>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {status ? <Alert tone="info">{status}</Alert> : null}
      {settings ? (
        <PlatformDeskDisclosure summary="Adapter settings (SMS, WhatsApp, Web Push)">
        <form onSubmit={(e) => void onSave(e)} className="ms-plat-form-grid ms-plat-form-grid--actions">
          <label>
            SMS adapter
            <SelectMenu name="smsAdapter" defaultValue={settings.smsAdapter} options={[{ value: "none", label: "None" }, { value: "outbox", label: "Lab outbox" }, { value: "twilio", label: "Twilio" }, { value: "custom_http", label: "Custom HTTP" }]} />
          </label>
          <label>
            <input type="checkbox" name="smsPlatformEnabled" defaultChecked={settings.smsPlatformEnabled} /> SMS
            platform on
          </label>
          <TextField
            id="smsSenderId"
            name="smsSenderId"
            label="Sender ID"
            defaultValue={settings.smsSenderId ?? ''}
          />
          <TextField
            id="smsAccountSidSecretRef"
            name="smsAccountSidSecretRef"
            label={`Twilio Account SID secret ref${settings.smsAccountSidConfigured ? ' (configured)' : ''}`}
          />
          <TextField
            id="smsAuthSecretRef"
            name="smsAuthSecretRef"
            label={`Twilio Auth Token secret ref${settings.smsAuthSecretConfigured ? ' (configured)' : ''}`}
          />
          <TextField
            id="smsCustomUrl"
            name="smsCustomUrl"
            label="SMS custom HTTP URL"
            defaultValue={settings.smsCustomUrl ?? ''}
          />
          <TextField
            id="smsCustomSecretRef"
            name="smsCustomSecretRef"
            label={`SMS custom HTTP secret ref${settings.smsCustomSecretConfigured ? ' (configured)' : ''}`}
          />
          <label>
            <input type="checkbox" name="waPlatformEnabled" defaultChecked={settings.waPlatformEnabled} /> WhatsApp
            platform on
          </label>
          <TextField
            id="waCustomUrl"
            name="waCustomUrl"
            label="WhatsApp custom HTTP URL"
            defaultValue={settings.waCustomUrl ?? ''}
          />
          <TextField
            id="waCustomSecretRef"
            name="waCustomSecretRef"
            label={`WhatsApp custom HTTP secret ref${settings.waCustomSecretConfigured ? ' (configured)' : ''}`}
          />
          <label>
            Push adapter
            <SelectMenu name="pushAdapter" defaultValue={settings.pushAdapter} options={[{ value: "none", label: "None" }, { value: "outbox", label: "Lab outbox" }, { value: "web_push", label: "Web Push (VAPID)" }]} />
          </label>
          <label>
            <input
              type="checkbox"
              name="pushPlatformEnabled"
              defaultChecked={settings.pushPlatformEnabled}
            />{' '}
            Web Push platform on
          </label>
          <TextField
            id="vapidPublicKey"
            name="vapidPublicKey"
            label="VAPID public key"
            defaultValue={settings.vapidPublicKey ?? ''}
          />
          <TextField
            id="vapidPrivateSecretRef"
            name="vapidPrivateSecretRef"
            label={`VAPID private secret ref${settings.vapidPrivateConfigured ? ' (configured)' : ''}`}
          />
          <TextField
            id="vapidSubject"
            name="vapidSubject"
            label="VAPID subject (mailto: or https URL)"
            defaultValue={settings.vapidSubject ?? ''}
          />
          <Button type="submit">Save provision</Button>
        </form>
        </PlatformDeskDisclosure>
      ) : (
        <p>Loading provision…</p>
      )}
      <PlatformDeskDisclosure summary="Per-school channel availability">
      <table className="ms-plat-table">
        <thead>
          <tr>
            <th>School</th>
            <th>Package</th>
            <th>Email</th>
            <th>SMS</th>
            <th>WhatsApp</th>
            <th>Web Push</th>
          </tr>
        </thead>
        <tbody>
          {tenants.map((t) => (
            <tr key={t.tenantId}>
              <td>{t.displayName}</td>
              <td>
                {t.planCode ?? 'none'} (SMS {t.planSmsEnabled ? 'on' : 'off'} / WA{' '}
                {t.planWhatsappEnabled ? 'on' : 'off'})
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={t.emailAllowed}
                  onChange={(e) => void toggleTenant(t.tenantId, 'emailAllowed', e.target.checked)}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={t.smsEnabled}
                  onChange={(e) => void toggleTenant(t.tenantId, 'smsEnabled', e.target.checked)}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={t.whatsappEnabled}
                  onChange={(e) => void toggleTenant(t.tenantId, 'whatsappEnabled', e.target.checked)}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={t.webPushAllowed}
                  onChange={(e) => void toggleTenant(t.tenantId, 'webPushAllowed', e.target.checked)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </PlatformDeskDisclosure>
      <PlatformDeskDisclosure summary="Lab outbox inspection (SMS &amp; Web Push)">
        <SmsOutboxPanel />
        <PushOutboxPanel />
      </PlatformDeskDisclosure>
    </section>
  );
}
