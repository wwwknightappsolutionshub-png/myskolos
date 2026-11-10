import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { ExamPageClient } from './exam-page-client';

export const dynamic = 'force-dynamic';

export default async function ExamPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canWrite = me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!canWrite) {
    return <Alert tone="error">Teacher or school administrator access is required.</Alert>;
  }

  const [optsRes, listRes] = await Promise.all([
    serverApiFetch('/api/v1/exam-papers/options'),
    serverApiFetch('/api/v1/exam-papers'),
  ]);
  if (!optsRes.ok || !listRes.ok) {
    return (
      <Alert tone="error">
        Unable to load Exam Page ({[optsRes.status, listRes.status].join('/')}).
      </Alert>
    );
  }

  const options = (await optsRes.json()) as {
    classes: Array<{ id: string; name: string; academicYearId: string }>;
    subjects: Array<{ id: string; code: string; name: string }>;
    years: Array<{ id: string; name: string }>;
    gradebookColumns: Array<{ key: string; label: string }>;
  };
  const list = (await listRes.json()) as {
    papers: Array<{
      id: string;
      classGroupId: string;
      className: string;
      subjectId: string;
      subjectCode: string;
      subjectName: string;
      title: string;
      timeAllowedMinutes: number;
      versionCount: number;
      gradebookColumnKey: string | null;
      status: string;
      questionCount: number;
      totalMarks: number;
      createdByName: string;
      createdAt: string;
      mine: boolean;
    }>;
  };

  return (
    <ExamPageClient
      isAdmin={me.roles.includes('school_admin')}
      classes={options.classes}
      subjects={options.subjects}
      years={options.years}
      gradebookColumns={options.gradebookColumns}
      initialPapers={list.papers}
    />
  );
}
