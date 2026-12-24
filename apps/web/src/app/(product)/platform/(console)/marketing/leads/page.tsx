import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { MarketingLeadsClient } from './marketing-leads-client';

export const dynamic = 'force-dynamic';

export default function PlatformMarketingLeadsPage() {
  const group = getPlatformMenuGroup('schools')!;

  return (
    <PlatformModuleShell
      group={group}
      kicker="School operations"
      title="Marketing leads"
      purpose="Public site contact submissions. One row per email; autoresponse is limited to once per 24 hours."
      actions={[
        { href: '/platform/schools', label: 'Schools' },
        { href: '/platform/messaging', label: 'Messaging', primary: true },
      ]}
      showRelated={false}
    >
      <MarketingLeadsClient />
    </PlatformModuleShell>
  );
}