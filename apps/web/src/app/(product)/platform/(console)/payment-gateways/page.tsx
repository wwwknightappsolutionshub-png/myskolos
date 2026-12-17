import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { PlatformPaymentGatewaysClient } from './payment-gateways-client';

export const dynamic = 'force-dynamic';

export default function PlatformPaymentGatewaysPage() {
  const group = getPlatformMenuGroup('billing')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Payment gateways"
      purpose="Platform-only API secrets (encrypted at rest). One default provider for all schools. Bachs supports checkout in Phase A; other providers are connection + test only."
      actions={[
        { href: '/platform/billing', label: 'Billing' },
        { href: '/platform/payment-setup', label: 'School setup requests' },
      ]}
    >
      <PlatformPaymentGatewaysClient />
    </PlatformModuleShell>
  );
}