import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { InvoiceClient } from './invoice-client';

export const dynamic = 'force-dynamic';

export default async function InvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return <Alert tone="error">School administrator access is required.</Alert>;
  }
  const { invoiceId } = await params;
  const res = await serverApiFetch(`/api/v1/fees/invoices/${invoiceId}`);
  if (!res.ok) return <Alert tone="error">Invoice was not found.</Alert>;
  const data = (await res.json()) as { invoice: Record<string, unknown> };
  const invoiceNo = String(data.invoice.invoiceNumber ?? 'Invoice');
  return (
    <SchoolModuleShell
      title={invoiceNo}
      purpose="School-local invoice record. Posted amounts are not silently rewritten."
      actions={[{ href: '/app/fees', label: 'Accounts Hub' }]}
    >
      <InvoiceClient initial={data.invoice as never} />
    </SchoolModuleShell>
  );
}
