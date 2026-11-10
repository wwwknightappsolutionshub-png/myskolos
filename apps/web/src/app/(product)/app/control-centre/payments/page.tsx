import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { PaymentsSetupClient, type PaymentSetupState } from '../../payments/payments-client';
import { CtrlPage } from '../ctrl-kit';

export const dynamic = 'force-dynamic';

export default async function ControlPaymentsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return <Alert tone="error">school_admin is required to open Control Centre.</Alert>;
  }
  const res = await serverApiFetch('/api/v1/school/payment-setup');
  if (!res.ok) return <Alert tone="error">Unable to load payment setup ({res.status}).</Alert>;
  const data = (await res.json()) as { setup: PaymentSetupState };
  return (
    <CtrlPage
      title="Payments"
      detail="Connect your school’s Paystack subaccount to accept card and bank payments from parents directly into your own bank account. Manual payment methods (cash, POS, bank transfer) always remain available to staff regardless of this setting."
    >
      <PaymentsSetupClient canEdit ownerEmail={me.email} initial={data.setup} />
    </CtrlPage>
  );
}
