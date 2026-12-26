import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { IntegrationsClient } from './integrations-client';

export default function PlatformIntegrationsPage() {
  const group = getPlatformMenuGroup('services')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Integrations & Providers"
      purpose="Configure central email, SMS, WhatsApp, Web Push, and education registrations. Sample rows are examples. They do not connect a live provider."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[{ href: '/platform/services', label: 'Services' }]}
    >
      <IntegrationsClient />
    </PlatformModuleShell>
  );
}
