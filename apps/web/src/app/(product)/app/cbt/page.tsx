import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { CbtClient } from './cbt-client';

export const dynamic = 'force-dynamic';

export default async function CbtPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const staff = me.roles.includes('school_admin') || me.roles.includes('teacher');
  const student = me.roles.includes('student');
  if (!staff && !student) {
    return (
      <SchoolModuleShell title="CBT" purpose="Computer-based tests for assigned classes.">
        <Alert tone="error">Teacher, school administrator, or student access is required.</Alert>
      </SchoolModuleShell>
    );
  }

  const examsRes = await serverApiFetch('/api/v1/cbt/exams');
  if (!examsRes.ok) {
    return <Alert tone="error">Unable to load CBT exams ({examsRes.status}).</Alert>;
  }
  const examsData = (await examsRes.json()) as {
    exams: Array<{
      id: string;
      paperTitle: string;
      className: string;
      subjectName: string;
      startsAt: string;
      endsAt: string;
      durationMinutes: number;
      status: string;
      canManage: boolean;
    }>;
  };

  let papers: Array<{
    id: string;
    title: string;
    classGroupId: string;
    className: string;
    durationMinutes: number;
  }> = [];
  if (staff) {
    const optRes = await serverApiFetch('/api/v1/cbt/exams/options');
    if (optRes.ok) {
      const opt = (await optRes.json()) as { papers: typeof papers };
      papers = opt.papers;
    }
  }

  return (
    <SchoolModuleShell
      title="CBT"
      purpose="Schedule a final exam paper, then students sit it in the published window. Server clock only. Not AI and not a live exam board."
      actions={
        staff
          ? [
              { href: '/app/exam-page', label: 'Exam papers' },
              { href: '/app/questions-archive', label: 'Questions' },
            ]
          : [{ href: '/app/portal', label: 'Dashboard' }]
      }
    >
      <CbtClient role={staff ? 'staff' : 'student'} exams={examsData.exams} papers={papers} />
    </SchoolModuleShell>
  );
}
