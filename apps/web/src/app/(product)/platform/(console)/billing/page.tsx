import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { BillingWorkspace } from './billing-workspace';

export const dynamic = 'force-dynamic';

export default function PlatformBillingPage() {
  const group = getPlatformMenuGroup('billing')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Billing"
      purpose="MySkolOS subscription administration for schools as customers — not parent fee collection."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/billing/mrr', label: 'Revenue & MRR' },
        { href: '/platform/schools', label: 'Schools' },
        { href: '/platform/reports', label: 'Reports', primary: true },
      ]}
    >
      <BillingWorkspace />
    </PlatformModuleShell>
  );
}