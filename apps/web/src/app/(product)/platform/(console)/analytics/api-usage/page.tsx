import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { ApiActivityPanel } from './api-activity-panel';

export const dynamic = 'force-dynamic';

export default function PlatformApiActivityPage() {
  const group = getPlatformMenuGroup('analytics')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Intelligence"
      title="API activity trends"
      purpose="Seven-day control-plane counts from audit events, platform sessions, worker receipts, and webhook deliveries. This is not HTTP access logs or an APM product."
      actions={[
        { href: '/platform/analytics', label: 'Analytics' },
        { href: '/platform/security-audit/denials', label: 'Session bursts' },
      ]}
    >
      <ApiActivityPanel />
    </PlatformModuleShell>
  );
}