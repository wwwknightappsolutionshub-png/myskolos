import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { HomeworkClient } from './homework-client';
import './homework-board.css';

export const dynamic = 'force-dynamic';

export default async function HomeworkPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const allowed = me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!allowed) {
    return (
      <SchoolModuleShell title="Homework" purpose="Teacher or school School lead access is required.">
        <Alert tone="error">Teacher or school School lead access is required to author homework.</Alert>
      </SchoolModuleShell>
    );
  }

  const optionsRes = await serverApiFetch('/api/v1/homework/options');
  if (!optionsRes.ok) {
    return <Alert tone="error">Unable to load homework classes ({optionsRes.status}).</Alert>;
  }
  const options = (await optionsRes.json()) as {
    classes: Array<{ classGroupId: string; className: string; academicYearId: string }>;
  };

  return (
    <SchoolModuleShell
      title="Homework"
      purpose="Write class homework, keep drafts, then publish so linked families see it. Assigned class only."
      actions={[
        { href: '/app/academics', label: 'Academics' },
        { href: '/app/portal/staff', label: 'About Me' },
      ]}
      destinations={[
        { href: '/app/assignments', label: 'Teaching assignments', detail: 'Who teaches which class' },
        { href: '/app/timesheet', label: 'Timesheet', detail: 'Class week' },
      ]}
    >
      <HomeworkClient classes={options.classes} />
    </SchoolModuleShell>
  );
}
