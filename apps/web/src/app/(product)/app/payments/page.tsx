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
        purpose="Configure bank transfers and the school connector for the platform payment gateway."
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
      purpose="Configure parent bank transfers and online card checkout for the platform default gateway (Bachs in Phase A). Manual payment methods (cash, POS, bank transfer) always remain available to staff."
    >
      <PaymentsSetupClient
        canEdit={me.roles.includes('school_admin')}
        ownerEmail={me.email}
        initial={data.setup}
      />
    </SchoolModuleShell>
  );
}
