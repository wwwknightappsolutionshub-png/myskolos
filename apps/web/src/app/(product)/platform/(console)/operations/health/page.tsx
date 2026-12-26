import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { OperationsHealthPanel } from './operations-health-panel';

export const dynamic = 'force-dynamic';

export default function PlatformOperationsHealthPage() {
  const group = getPlatformMenuGroup('operations')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Operations health"
      purpose="Sampled tenant database probes, local private-file storage, worker heartbeat, incidents, and maintenance windows. This is not Contabo or GA readiness."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/operations', label: 'Operations' },
        { href: '/platform/health', label: 'Control-plane probe' },
      ]}
    >
      <OperationsHealthPanel />
    </PlatformModuleShell>
  );
}