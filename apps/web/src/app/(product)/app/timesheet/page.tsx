import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { TimesheetClient } from './timesheet-client';

export const dynamic = 'force-dynamic';

export default async function TimesheetPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return (
      <SchoolModuleShell title="Timesheet" purpose="Administrator access is required.">
        <Alert tone="error">School administrator access is required for timesheet authoring.</Alert>
      </SchoolModuleShell>
    );
  }

  const [bellRes, yearsRes, termsRes, classesRes] = await Promise.all([
    serverApiFetch('/api/v1/timesheet/bell-schedule'),
    serverApiFetch('/api/v1/school/academic-years'),
    serverApiFetch('/api/v1/school/academic-terms'),
    serverApiFetch('/api/v1/school/classes'),
  ]);

  if (!bellRes.ok || !yearsRes.ok || !termsRes.ok || !classesRes.ok) {
    return (
      <Alert tone="error">
        Unable to load timesheet (
        {[bellRes.status, yearsRes.status, termsRes.status, classesRes.status].join('/')}).
      </Alert>
    );
  }

  const bell = (await bellRes.json()) as {
    schedule: {
      id: string;
      weekDays: number[];
      periods: Array<{
        id: string;
        sortOrder: number;
        name: string;
        kind: string;
        startsAt: string;
        endsAt: string;
      }>;
    };
  };
  const years = (await yearsRes.json()) as {
    academicYears: Array<{ id: string; name: string; isCurrent?: boolean }>;
  };
  const terms = (await termsRes.json()) as {
    academicTerms: Array<{
      id: string;
      name: string;
      academicYearId: string;
      isCurrent?: boolean;
    }>;
  };
  const classes = (await classesRes.json()) as {
    classes: Array<{ id: string; name: string; academicYearId: string }>;
  };

  return (
    <SchoolModuleShell
      title="Timesheet"
      purpose="Break the school day into shared bell periods, allocate subject, teacher and room, then date a covering teacher without rewriting the week. Publish so families can see it."
      actions={[
        { href: '/app/academics', label: 'Academics' },
        { href: '/app/students', label: 'Students', primary: true },
      ]}
      destinations={[
        { href: '/app/academics', label: 'Academics', detail: 'Years & classes' },
        { href: '/app/attendance', label: 'Attendance', detail: 'Daily registers' },
        { href: '/app/pupils-id', label: 'Pupils ID', detail: 'ID cards' },
      ]}
    >
      <TimesheetClient
        initialBell={bell.schedule}
        years={years.academicYears}
        terms={terms.academicTerms}
        classes={classes.classes}
      />
    </SchoolModuleShell>
  );
}
