import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { PaymentsSetupClient, type PaymentSetupState } from './payments-client';

export const dynamic = 'force-dynamic';

function canView(roles: string[]): boolean {
  return roles.includes('school_admin') || roles.includes('bursar') || roles.includes('accounts');
}

export default async function PaymentsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!canView(me.roles)) {
    return (
      <SchoolModuleShell
        title="Payments"
        purpose="Connect the school bank account so the platform can complete assisted Paystack setup."
      >
        <Alert tone="error">school_admin, bursar, or accounts is required.</Alert>
      </SchoolModuleShell>
    );
  }

  const res = await serverApiFetch('/api/v1/school/payment-setup');
  if (!res.ok) {
    return <Alert tone="error">Unable to load payment setup ({res.status}).</Alert>;
  }
  const data = (await res.json()) as { setup: PaymentSetupState };

  return (
    <SchoolModuleShell
      title="Payments"
      purpose="Connect your school's Paystack subaccount to accept card and bank payments from parents directly into your own bank account. Manual payment methods (cash, POS, bank transfer) always remain available to staff regardless of this setting."
    >
      <PaymentsSetupClient
        canEdit={me.roles.includes('school_admin')}
        ownerEmail={me.email}
        initial={data.setup}
      />
    </SchoolModuleShell>
  );
}
