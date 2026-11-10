import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ResultCheckerClient } from './result-checker-client';

export const dynamic = 'force-dynamic';

export default async function ResultCheckerPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const isAdmin = me.roles.includes('school_admin');
  const canSell =
    isAdmin || me.roles.includes('bursar') || me.roles.includes('accounts');
  const [termsRes, batchesRes, salesRes] = await Promise.all([
    serverApiFetch('/api/v1/school/academic-terms'),
    isAdmin ? serverApiFetch('/api/v1/result-pins/batches') : Promise.resolve(null),
    canSell ? serverApiFetch('/api/v1/result-pin-sales') : Promise.resolve(null),
  ]);

  if (!termsRes.ok) {
    return <Alert tone="error">Unable to load terms ({termsRes.status}).</Alert>;
  }

  const termsData = (await termsRes.json()) as {
    academicTerms: Array<{
      id: string;
      name: string;
      academicYearId: string;
      yearName?: string;
      startsOn: string;
      endsOn: string;
    }>;
  };

  let batches: Array<{
    id: string;
    academicTermId: string;
    termName: string;
    yearName: string;
    quantity: number;
    usesPerPin: number;
    activeCount: number;
    voidedCount: number;
    unsoldCount?: number;
    createdAt: string;
  }> = [];
  let sales: Array<{
    id: string;
    studentName: string;
    admissionNumber: string;
    invoiceId: string;
    invoiceNumber: string;
    quantity: number;
    unitPriceKobo: number;
    status: string;
    serials: string[];
  }> = [];

  if (isAdmin && batchesRes && batchesRes.ok) {
    const data = (await batchesRes.json()) as { batches: typeof batches };
    batches = data.batches;
  }
  if (canSell && salesRes && salesRes.ok) {
    const data = (await salesRes.json()) as { sales: typeof sales };
    sales = data.sales;
  }

  return (
    <SchoolModuleShell
      title="Result PINs"
      purpose="PIN cards for classes released with “Result PIN required”. Sell or hand them out at the school."
      actions={[
        { href: '/app/report-cards', label: 'Report cards' },
        { href: '/app/grades-logbook', label: 'Grades logbook', primary: true },
      ]}
      destinations={[
        { href: '/app/report-cards', label: 'Report Cards', detail: 'Issue' },
        { href: '/app/grades-logbook', label: 'Grades Logbook', detail: 'Marks' },
      ]}
    >
      <ResultCheckerClient
        isAdmin={isAdmin}
        canSell={canSell}
        terms={termsData.academicTerms}
        initialBatches={batches}
        initialSales={sales}
      />
    </SchoolModuleShell>
  );
}
