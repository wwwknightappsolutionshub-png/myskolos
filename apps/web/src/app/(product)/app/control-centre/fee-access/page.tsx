import { Alert } from '@myskolos/ui';
import { loadControlCentre } from '../control-data';
import { CtrlPage } from '../ctrl-kit';
import { FeeAccessClient } from './fee-access-client';

export const dynamic = 'force-dynamic';

export default async function FeeAccessPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return (
    <CtrlPage
      title="Fee recording access"
      detail="PRODUCT-SPEC segregation of duties: finance staff issue invoices; payment recording follows this matrix."
    >
      <FeeAccessClient initialRoles={loaded.data.settings.feePaymentRecordRoles ?? ['bursar', 'accounts']} />
    </CtrlPage>
  );
}