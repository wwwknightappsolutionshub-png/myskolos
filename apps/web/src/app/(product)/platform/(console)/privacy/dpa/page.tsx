import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { DpaTrackerPanel } from './dpa-tracker-panel';

export const dynamic = 'force-dynamic';

export default function PlatformDpaTrackerPage() {
  const group = getPlatformMenuGroup('privacy')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Privacy"
      title="Data-processing agreement follow-up"
      purpose="Per-school record of whether a copy of the owner draft has been requested or sent. The draft is not a signed agreement, not a legal certification, and not permission to use live school data."
      actions={[
        { href: '/platform/privacy', label: 'Privacy records' },
        { href: '/platform/readiness', label: 'Readiness' },
      ]}
    >
      <DpaTrackerPanel />
    </PlatformModuleShell>
  );
}
