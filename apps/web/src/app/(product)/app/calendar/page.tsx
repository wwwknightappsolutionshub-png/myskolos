import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { CalendarClient } from './calendar-client';

export const dynamic = 'force-dynamic';

export default async function CalendarPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Event Calendar"
      purpose="Public holidays, term dates and your school’s events."
    >
      <CalendarClient roles={me.roles} />
    </SchoolModuleShell>
  );
}
