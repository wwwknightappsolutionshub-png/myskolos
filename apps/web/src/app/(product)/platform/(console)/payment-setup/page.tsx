import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { PlatformPaymentSetupClient } from './payment-setup-client';

export const dynamic = 'force-dynamic';

export default function PlatformPaymentSetupPage() {
  const group = getPlatformMenuGroup('billing')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="School payment setup"
      purpose="Bank details submitted by school owners for assisted Paystack subaccount setup. Acting here does not enable live card collection."
      actions={[
        { href: '/platform/billing', label: 'Billing' },
        { href: '/platform/schools', label: 'Schools', primary: true },
      ]}
    >
      <PlatformPaymentSetupClient />
    </PlatformModuleShell>
  );
}
