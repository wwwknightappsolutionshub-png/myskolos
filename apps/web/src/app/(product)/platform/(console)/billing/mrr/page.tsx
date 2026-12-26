import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { MrrDashboard } from './mrr-dashboard';

export const dynamic = 'force-dynamic';

export default function PlatformMrrPage() {
  const group = getPlatformMenuGroup('billing')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Finance"
      title="Revenue & MRR"
      purpose="SaaS recurring revenue and cash from the control-plane ledger only (ADR-017 B4). Not school fee collection."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/billing', label: 'Billing desk' },
        { href: '/platform/reports', label: 'Reports', primary: true },
      ]}
    >
      <MrrDashboard />
    </PlatformModuleShell>
  );
}