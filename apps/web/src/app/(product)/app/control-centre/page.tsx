import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { CtrlPage } from './ctrl-kit';
import { SETTINGS_SECTIONS, channelHeadline, paystackHeadline, backupHeadline } from './settings-catalogue';
import { SettingsHub, type IntegrationRow } from './settings-hub';
import './settings-hub.css';

export const dynamic = 'force-dynamic';

export default async function ControlCentrePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return <Alert tone="error">A school administrator is required to open Settings.</Alert>;
  }

  const [channelsRes, integrationRes] = await Promise.all([
    serverApiFetch('/api/v1/school/control-centre/channels'),
    serverApiFetch('/api/v1/school/control-centre/integration-status'),
  ]);

  const integrations: IntegrationRow[] = [];
  if (!channelsRes.ok) {
    integrations.push({
      name: 'Email, SMS, and WhatsApp',
      headline: 'Not configured',
      detail: 'Status could not be loaded.',
    });
  } else {
    const body = (await channelsRes.json()) as {
      channels?: Array<{ channel?: string; statusLabel?: string }>;
    };
    const names: Record<string, string> = { email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp', web_push: 'Web Push' };
    for (const row of body.channels ?? []) {
      const label = String(row.statusLabel ?? '');
      integrations.push({
        name: names[String(row.channel)] ?? String(row.channel ?? 'Channel'),
        headline: channelHeadline(label),
        detail: label,
      });
    }
    if (integrations.length === 0) {
      integrations.push({ name: 'Email, SMS, and WhatsApp', headline: 'Not configured', detail: '' });
    }
  }

  let paystackConnected = false;
  let backupDetail = 'Read-only. Restore is platform-operated.';
  if (integrationRes.ok) {
    const body = (await integrationRes.json()) as {
      paystackConnected?: boolean;
      backup?: { headline?: 'Connected' | 'Not connected'; detail?: string; lastBackupAt?: string | null };
    };
    paystackConnected = Boolean(body.paystackConnected);
    if (body.backup?.detail) backupDetail = body.backup.detail;
    if (body.backup?.lastBackupAt) {
      backupDetail = `${backupDetail} Last backup ${body.backup.lastBackupAt.slice(0, 10)}.`;
    }
    integrations.push({
      name: 'School database backup',
      headline: backupHeadline(body.backup?.headline ?? 'Not connected'),
      detail: backupDetail,
    });
  }

  integrations.push({
    name: 'Paystack',
    headline: paystackHeadline(paystackConnected),
    detail: paystackConnected
      ? 'Platform secret, school opt-in, and subaccount are all present.'
      : 'Live card payments stay off until a platform secret is saved. A school bank request is not a live connection.',
  });

  return (
    <CtrlPage home title="Settings" detail="School settings for this school. Backup status is read-only; restore stays with the platform operator.">
      <SettingsHub sections={SETTINGS_SECTIONS} integrations={integrations} />
    </CtrlPage>
  );
}
