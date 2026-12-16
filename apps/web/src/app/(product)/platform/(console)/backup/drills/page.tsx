import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { RestoreDrillsPanel } from './restore-drills-panel';

export const dynamic = 'force-dynamic';

export default function PlatformRestoreDrillsPage() {
  const group = getPlatformMenuGroup('backup')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Restore-drill history"
      purpose="Lab notes of practice recoveries: who recorded them, the result, and the minutes they wrote down. This page does not run a restore and does not prove off-site backup."
      actions={[
        { href: '/platform/backup', label: 'Backup inventory' },
        { href: '/platform/operations', label: 'Operations' },
      ]}
    >
      <RestoreDrillsPanel />
    </PlatformModuleShell>
  );
}
