import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { ReportsDashboard } from './reports-dashboard';

export const dynamic = 'force-dynamic';

export default function PlatformReportsPage() {
  const group = getPlatformMenuGroup('reports')!;

  return (
    <PlatformModuleShell
      group={group}
      kicker="Governance"
      title="Reports"
      purpose="Platform-level report pack from live control-plane queries. Aggregates only — no school pupil or finance export here."
      actions={[
        { href: '/platform/reports/lifecycle', label: 'Lifecycle export' },
        { href: '/platform/reports/security-trends', label: 'Security trends' },
        { href: '/platform/analytics', label: 'Analytics', primary: true },
      ]}
    >
      <ReportsDashboard />
    </PlatformModuleShell>
  );
}