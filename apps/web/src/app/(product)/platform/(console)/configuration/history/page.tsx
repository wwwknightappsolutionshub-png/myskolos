import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { ConfigHistoryPanel } from './config-history-panel';

export const dynamic = 'force-dynamic';

export default function PlatformConfigHistoryPage() {
  const group = getPlatformMenuGroup('configuration')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Configuration-change history"
      purpose="Who changed public configuration keys. Secrets are rejected at save time and redacted if they appear in audit meta."
      actions={[
        { href: '/platform/configuration', label: 'Configuration' },
        { href: '/platform/email', label: 'Email settings' },
      ]}
    >
      <ConfigHistoryPanel />
    </PlatformModuleShell>
  );
}