import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { AnalyticsDashboard } from './analytics-dashboard';

export const dynamic = 'force-dynamic';

export default function PlatformAnalyticsPage() {
  const group = getPlatformMenuGroup('analytics')!;

  return (
    <PlatformModuleShell
      group={group}
      kicker="Intelligence"
      title="Analytics"
      purpose="Authorised control-plane aggregates with live charts — no invented usage series or school pupil rows."
      actions={[
        { href: '/platform/analytics/api-usage', label: 'API activity' },
        { href: '/platform/security-audit', label: 'Security audit' },
        { href: '/platform/schools', label: 'Schools', primary: true },
      ]}
    >
      <AnalyticsDashboard />
    </PlatformModuleShell>
  );
}