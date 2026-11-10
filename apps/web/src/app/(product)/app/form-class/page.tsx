import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { DashBoard } from '@/components/dash/DashLayout';

export const dynamic = 'force-dynamic';

export default async function FormClassPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('teacher') && !me.roles.includes('school_admin')) {
    return (
      <SchoolModuleShell title="Form class" purpose="Teacher access is required for form-class tools.">
        <Alert tone="error">Teacher access is required for form-class tools.</Alert>
      </SchoolModuleShell>
    );
  }

  const res = await serverApiFetch('/api/v1/school/dashboard/teacher');
  if (!res.ok) {
    return <Alert tone="error">Unable to load form-class assignments ({res.status}).</Alert>;
  }
  const payload = (await res.json()) as {
    context: {
      formClassAssignments: Array<{
        id: string;
        classGroupId: string;
        className: string;
        academicYearName: string;
        status: string;
      }>;
      teachingAssignmentCount: number;
    };
  };

  const active = payload.context.formClassAssignments.filter((a) => a.status === 'active');

  if (active.length === 0) {
    return (
      <SchoolModuleShell
        title="Form class"
        purpose="Form Teacher is an assignment, not a separate login role."
        actions={[{ href: '/app/portal/staff', label: 'About Me', primary: true }]}
      >
        <Alert>
          Form class stays empty until a school administrator assigns you as form teacher for a
          class. That is an assignment on your staff profile, not a separate login role. Create and
          link a staff profile first if this account does not have one.
        </Alert>
      </SchoolModuleShell>
    );
  }

  return (
    <SchoolModuleShell
      title="Form class"
      purpose="These controls are limited to your assigned class groups."
      actions={[
        { href: '/app/attendance', label: 'Attendance' },
        { href: '/app/results', label: 'Results', primary: true },
      ]}
      stats={[
        { label: 'Form classes', value: String(active.length) },
        {
          label: 'Subject assignments',
          value: String(payload.context.teachingAssignmentCount),
          note: 'Separate from form-class',
        },
      ]}
      destinations={[
        { href: '/app/attendance', label: 'Attendance', detail: 'Registers' },
        { href: '/app/results', label: 'Results', detail: 'Release workflow' },
        { href: '/app/announcements', label: 'Notices', detail: 'Class messages' },
      ]}
    >
      <DashBoard title="Assigned form classes" subtitle="Active assignment only">
        <ul className="ms-ov-grant-feed">
          {active.map((row) => (
            <li key={row.id}>
              <strong>
                {row.className} · {row.academicYearName}
              </strong>
              <span>
                {' '}
                <a href={`/app/attendance?classGroupId=${encodeURIComponent(row.classGroupId)}`}>
                  Attendance
                </a>
                {' · '}
                <a href="/app/results">Results</a>
              </span>
            </li>
          ))}
        </ul>
      </DashBoard>
    </SchoolModuleShell>
  );
}
