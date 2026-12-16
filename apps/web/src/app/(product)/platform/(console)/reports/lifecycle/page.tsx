import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { LifecycleExportPanel } from './lifecycle-export-panel';

export const dynamic = 'force-dynamic';

export default function PlatformLifecycleExportPage() {
  const group = getPlatformMenuGroup('reports')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Governance"
      title="School lifecycle export"
      purpose="Control-plane directory: slug, display name, lifecycle state, and primary host. No pupil, finance, or database-credential columns."
      actions={[
        { href: '/platform/reports', label: 'Reports' },
        { href: '/platform/schools', label: 'Schools' },
      ]}
    >
      <LifecycleExportPanel />
    </PlatformModuleShell>
  );
}
