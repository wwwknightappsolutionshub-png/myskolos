import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { AttendanceClient, SubjectPeriodAttendanceClient } from './attendance-client';

export const dynamic = 'force-dynamic';

export default async function AttendancePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const isAdmin = me.roles.includes('school_admin');
  const isTeacher = me.roles.includes('teacher');
  if (!isAdmin && !isTeacher) {
    return (
      <SchoolModuleShell
        title="Attendance"
        purpose="Daily registers require a school administrator or an active form-teacher assignment."
      >
        <Alert tone="error">The teacher role alone does not grant all-class access.</Alert>
      </SchoolModuleShell>
    );
  }

  const [classesRes, offeringsRes] = await Promise.all([
    serverApiFetch('/api/v1/attendance/classes'),
    serverApiFetch('/api/v1/attendance/subject-period/offerings'),
  ]);
  if (!classesRes.ok) {
    return <Alert tone="error">Unable to load attendance classes ({classesRes.status}).</Alert>;
  }
  const payload = (await classesRes.json()) as {
    classes: Array<{
      id: string;
      name: string;
      academicYearId: string;
      academicYearName: string;
    }>;
  };
  const subjectPeriod = offeringsRes.ok
    ? ((await offeringsRes.json()) as {
        enabled: boolean;
        offerings: Array<{
          offeringId: string;
          classGroupId: string;
          className: string;
          subjectName: string;
        }>;
      })
    : { enabled: false, offerings: [] };

  return (
    <SchoolModuleShell
      title="Attendance"
      purpose="Form and class teachers mark the daily pupil register for assigned classes. Subject teaching assignments do not grant register access."
      actions={[
        { href: '/app/students', label: 'Students' },
        { href: '/app/form-class', label: 'Form class', primary: true },
      ]}
      destinations={[
        { href: '/app/students', label: 'Students', detail: 'Enrolments' },
        { href: '/app/assessments', label: 'Assessments', detail: 'Scores' },
        { href: '/app/reports', label: 'Reports', detail: 'Exports' },
      ]}
    >
      {!isAdmin && payload.classes.length === 0 && !(subjectPeriod.enabled && subjectPeriod.offerings.length) ? (
        <Alert tone="error">
          You can only mark registers for classes where you have an active form-teacher assignment.
        </Alert>
      ) : payload.classes.length > 0 || isAdmin ? (
        <AttendanceClient
          canEdit={isAdmin || isTeacher}
          isAdmin={isAdmin}
          classes={payload.classes}
        />
      ) : null}
      {subjectPeriod.enabled && subjectPeriod.offerings.length > 0 ? (
        <SubjectPeriodAttendanceClient
          canEdit={isAdmin || isTeacher}
          offerings={subjectPeriod.offerings}
        />
      ) : null}
    </SchoolModuleShell>
  );
}
