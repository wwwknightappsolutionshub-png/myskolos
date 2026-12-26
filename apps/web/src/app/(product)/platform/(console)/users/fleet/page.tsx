import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { SchoolUsersFleetPanel } from './school-users-fleet-panel';

export const dynamic = 'force-dynamic';

export default function PlatformSchoolUsersFleetPage() {
  const group = getPlatformMenuGroup('users')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Schools & access"
      title="Fleet rollups"
      purpose="Per-school population and account counts from B4 rollups. No cross-tenant directory of names, emails, or pupil records."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/schools', label: 'School registry' },
        { href: '/platform/support-grants', label: 'Support grants' },
        { href: '/platform/users', label: 'Platform users', primary: true },
      ]}
    >
      <SchoolUsersFleetPanel />
    </PlatformModuleShell>
  );
}