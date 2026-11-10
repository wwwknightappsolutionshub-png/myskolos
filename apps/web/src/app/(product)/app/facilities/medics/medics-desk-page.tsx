import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { MedicsClient } from './medics-client';
import type { MedicsTab } from './medics-client';

export async function MedicsDeskPage({
  tab,
  title,
  purpose,
}: {
  tab: MedicsTab;
  title: string;
  purpose: string;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title={title}
      purpose={purpose}
      pageClass="ms-ov--medics"
      actions={[{ href: '/app', label: 'Dashboard' }]}
    >
      <p className="ms-led-meta" style={{ marginTop: 0 }}>
        <a className="ms-transport-link" href="/app">
          ← Clinic dashboard
        </a>
      </p>
      <MedicsClient initialTab={tab} hideTabs />
    </SchoolModuleShell>
  );
}
