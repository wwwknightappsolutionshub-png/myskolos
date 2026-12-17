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
      detail="Manage bank transfer details and the school payment connector (Bachs destination account when that is the platform default). Online card checkout shows Coming soon until platform keys and school fields are complete. Manual recording always stays available to staff."
    >
      <PaymentsSetupClient canEdit ownerEmail={me.email} initial={data.setup} />
    </CtrlPage>
  );
}
