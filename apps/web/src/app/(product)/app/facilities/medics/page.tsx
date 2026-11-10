import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { RoleDeskCards } from '@/components/dash/RoleDeskCards';
import { MEDICS_DESK_CARDS } from '@/lib/role-desk';

export const dynamic = 'force-dynamic';

export default async function MedicsHubPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Medics"
      purpose="Open a clinic tool. Each card is a separate page."
      pageClass="ms-ov--medics"
    >
      <RoleDeskCards cards={MEDICS_DESK_CARDS} label="Clinic tools" />
    </SchoolModuleShell>
  );
}
