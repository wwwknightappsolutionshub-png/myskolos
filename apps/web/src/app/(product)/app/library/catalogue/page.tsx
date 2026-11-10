import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { LibraryCatalogueBoard } from '../library-desk-client';

export const dynamic = 'force-dynamic';

export default async function LibraryCataloguePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Catalogue"
      purpose="Titles and copies on the shelf for this school host."
      actions={[{ href: '/app', label: 'Dashboard' }]}
    >
      <LibraryCatalogueBoard />
    </SchoolModuleShell>
  );
}
