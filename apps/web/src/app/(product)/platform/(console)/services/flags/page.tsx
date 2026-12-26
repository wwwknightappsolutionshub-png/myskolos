import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { FeatureFlagsPanel } from './feature-flags-panel';

export const dynamic = 'force-dynamic';

export default function PlatformFeatureFlagsPage() {
  const group = getPlatformMenuGroup('services')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Product management"
      title="Feature flags"
      purpose="Control-plane flags with tenant overrides and audited changes. Runtime gates apply where documented."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/services', label: 'Services' },
        { href: '/platform/billing', label: 'Billing', primary: true },
      ]}
    >
      <FeatureFlagsPanel />
    </PlatformModuleShell>
  );
}