import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { AssignmentsClient } from './assignments-client';

export const dynamic = 'force-dynamic';

export default async function AssignmentsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canEdit = me.roles.includes('school_admin');
  if (!canEdit) {
    return (
      <SchoolModuleShell title="Assignments" purpose="Administrator access is required.">
        <Alert tone="error">Only school administrators can manage staff assignments.</Alert>
      </SchoolModuleShell>
    );
  }

  const [staffRes, formRes, teachRes, classesRes, offeringsRes, yearsRes, subjectsRes] =
    await Promise.all([
      serverApiFetch('/api/v1/staff'),
      serverApiFetch('/api/v1/form-teacher-assignments'),
      serverApiFetch('/api/v1/teaching-assignments'),
      serverApiFetch('/api/v1/school/classes'),
      serverApiFetch('/api/v1/school/class-subject-offerings'),
      serverApiFetch('/api/v1/school/academic-years'),
      serverApiFetch('/api/v1/school/subjects'),
    ]);

  if (
    !staffRes.ok ||
    !formRes.ok ||
    !teachRes.ok ||
    !classesRes.ok ||
    !offeringsRes.ok ||
    !yearsRes.ok ||
    !subjectsRes.ok
  ) {
    return <Alert tone="error">Unable to load assignments.</Alert>;
  }

  const staffPayload = (await staffRes.json()) as {
    staff: Array<{
      id: string;
      accountId: string | null;
      staffNumber: string;
      givenName: string;
      familyName: string;
      employmentStatus: string;
      accountEmail: string | null;
    }>;
    teacherAccounts: Array<{
      id: string;
      email: string;
      displayName: string;
      status: string;
      staffProfileId: string | null;
    }>;
  };
  const formPayload = (await formRes.json()) as {
    assignments: Array<{
      id: string;
      staffProfileId: string;
      staffName: string;
      staffNumber: string;
      classGroupId: string;
      className: string;
      academicYearName: string;
      startsOn: string;
      endsOn: string | null;
      status: string;
    }>;
  };
  const teachPayload = (await teachRes.json()) as {
    assignments: Array<{
      id: string;
      staffProfileId: string;
      staffName: string;
      staffNumber: string;
      classSubjectOfferingId: string;
      className: string;
      subjectCode: string;
      subjectName: string;
      academicYearName: string;
      startsOn: string;
      endsOn: string | null;
      status: string;
    }>;
  };
  const classesPayload = (await classesRes.json()) as {
    classes: Array<{ id: string; name: string; academicYearId: string }>;
  };
  const offeringsPayload = (await offeringsRes.json()) as {
    offerings: Array<{
      id: string;
      classGroupId: string;
      subjectId: string;
      academicYearId: string;
    }>;
  };
  const yearsPayload = (await yearsRes.json()) as {
    academicYears: Array<{ id: string; name: string }>;
  };
  const subjectsPayload = (await subjectsRes.json()) as {
    subjects: Array<{ id: string; code: string; name: string; active: boolean }>;
  };

  return (
    <SchoolModuleShell
      title="Assignments"
      purpose="School-local form-teacher and subject teaching assignments. Subject teaching does not grant daily-register access."
      actions={[
        { href: '/app/staff', label: 'Staff' },
        { href: '/app/attendance', label: 'Attendance', primary: true },
      ]}
      destinations={[
        { href: '/app/staff', label: 'Staff', detail: 'Directory' },
        { href: '/app/attendance', label: 'Attendance', detail: 'Registers' },
        { href: '/app/academics', label: 'Academics', detail: 'Classes & subjects' },
        { href: '/app/timesheet', label: 'Timesheet', detail: 'Bell & week' },
      ]}
    >
      <AssignmentsClient
        canEdit={canEdit}
        staff={staffPayload.staff}
        teacherAccounts={staffPayload.teacherAccounts}
        formAssignments={formPayload.assignments}
        teachingAssignments={teachPayload.assignments}
        classes={classesPayload.classes}
        offerings={offeringsPayload.offerings}
        years={yearsPayload.academicYears}
        subjects={subjectsPayload.subjects}
      />
    </SchoolModuleShell>
  );
}
