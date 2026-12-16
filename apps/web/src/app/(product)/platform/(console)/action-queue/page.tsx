import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { ActionQueuePanel } from './action-queue-panel';

export const dynamic = 'force-dynamic';

export default function PlatformActionQueuePage() {
  const group = getPlatformMenuGroup('overview')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Overview"
      title="Action queue"
      purpose="Open incidents, support tickets, pending grants, break-glass reviews, and schools stuck in a failure or offboarding state. This list is built from those records — it is not a second task system."
      actions={[
        { href: '/platform', label: 'Overview' },
        { href: '/platform/operations', label: 'Operations' },
        { href: '/platform/support-grants', label: 'Grants' },
      ]}
    >
      <ActionQueuePanel />
    </PlatformModuleShell>
  );
}
