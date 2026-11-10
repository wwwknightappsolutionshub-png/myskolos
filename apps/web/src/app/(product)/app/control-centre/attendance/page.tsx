import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { AttendanceSettingsClient } from './attendance-client';

export const dynamic = 'force-dynamic';

export default async function ControlAttendancePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return <Alert tone="error">school_admin is required to open Control Centre.</Alert>;
  }
  const res = await serverApiFetch('/api/v1/performance/settings');
  if (!res.ok) return <Alert tone="error">Unable to load attendance settings ({res.status}).</Alert>;
  const data = (await res.json()) as {
    attendanceLinePercent: number;
    subjectPeriodAttendance: boolean;
  };
  return <AttendanceSettingsClient initial={data} />;
}
