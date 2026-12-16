import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { SecurityTrendsPanel } from './security-trends-panel';

export const dynamic = 'force-dynamic';

export default function PlatformSecurityTrendsPage() {
  const group = getPlatformMenuGroup('reports')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Governance"
      title="Security and incident trends"
      purpose="Seven-day UTC counts from platform login failures, denied audits, support grants, break-glass actions, and recorded incidents. This is not a SIEM."
      actions={[
        { href: '/platform/reports', label: 'Reports' },
        { href: '/platform/security-audit/denials', label: 'Denials desk' },
      ]}
    >
      <SecurityTrendsPanel />
    </PlatformModuleShell>
  );
}
