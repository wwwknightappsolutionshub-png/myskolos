import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { InfrastructureSettingsPanel } from './infrastructure-panel';

export const dynamic = 'force-dynamic';

export default function PlatformInfrastructurePage() {
  const group = getPlatformMenuGroup('infrastructure')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Infrastructure"
      purpose="Owner-managed hosting, domain, backup, secrets, alerts, and egress settings."
      showRelated={false}
      showCatalogCoverage={false}
    >
      <InfrastructureSettingsPanel />
    </PlatformModuleShell>
  );
}
