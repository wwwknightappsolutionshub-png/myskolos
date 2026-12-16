import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { SchoolUsersFleetPanel } from './school-users-fleet-panel';

export const dynamic = 'force-dynamic';

export default function PlatformSchoolUsersFleetPage() {
  const group = getPlatformMenuGroup('users')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform administration"
      title="School user fleet"
      purpose="Per-school population and account counts from B4 rollups. No cross-tenant directory of names, emails, or pupil records."
      actions={[
        { href: '/platform/users', label: 'Platform users' },
        { href: '/platform/analytics', label: 'Analytics', primary: true },
      ]}
    >
      <SchoolUsersFleetPanel />
    </PlatformModuleShell>
  );
}