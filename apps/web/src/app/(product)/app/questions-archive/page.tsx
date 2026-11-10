import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { QuestionsArchiveClient } from './questions-archive-client';

export const dynamic = 'force-dynamic';

export default async function QuestionsArchivePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canWrite = me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!canWrite) {
    return <Alert tone="error">Teacher or school administrator access is required.</Alert>;
  }

  const classPref = '';
  const [optsRes, listRes] = await Promise.all([
    serverApiFetch('/api/v1/question-archive/options'),
    serverApiFetch('/api/v1/question-archive?status=draft'),
  ]);
  if (!optsRes.ok || !listRes.ok) {
    return (
      <Alert tone="error">
        Unable to load Questions Archive ({[optsRes.status, listRes.status].join('/')}).
      </Alert>
    );
  }

  const options = (await optsRes.json()) as {
    classes: Array<{ id: string; name: string; academicYearId: string }>;
    subjects: Array<{ id: string; code: string; name: string }>;
  };
  const list = (await listRes.json()) as {
    questions: Array<{
      id: string;
      classGroupId: string;
      className: string;
      subjectId: string;
      subjectCode: string;
      subjectName: string;
      topic: string;
      stem: string;
      optionA: string;
      optionB: string;
      optionC: string;
      optionD: string;
      correctOption: string;
      difficulty: string;
      status: string;
      createdByName: string;
      createdAt: string;
      mine: boolean;
    }>;
    counts: { draft: number; approved: number; retired: number };
  };

  return (
    <QuestionsArchiveClient
      isAdmin={me.roles.includes('school_admin')}
      classes={options.classes}
      subjects={options.subjects}
      initialClassId={options.classes[0]?.id ?? classPref}
      initialSubjectId={options.subjects[0]?.id ?? ''}
      initialQuestions={list.questions}
      initialCounts={list.counts}
    />
  );
}
