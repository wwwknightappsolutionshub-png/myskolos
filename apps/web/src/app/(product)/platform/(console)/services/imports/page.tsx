import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { ImportExportJobsPanel } from './import-export-jobs-panel';

export const dynamic = 'force-dynamic';

export default function PlatformImportExportJobsPage() {
  const group = getPlatformMenuGroup('services')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Product management"
      title="Import & export jobs"
      purpose="Fleet view of school-scoped bulk import jobs (metadata and counts only). Platform async export jobs remain deferred."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/services', label: 'Services' },
        { href: '/platform/schools', label: 'Schools' },
      ]}
    >
      <ImportExportJobsPanel />
    </PlatformModuleShell>
  );
}