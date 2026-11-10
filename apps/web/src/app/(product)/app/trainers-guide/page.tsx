import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { TrainersGuideClient } from './trainers-guide-client';

export const dynamic = 'force-dynamic';

export default async function TrainersGuidePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canWrite = me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!canWrite) {
    return <Alert tone="error">Teacher or school administrator access is required.</Alert>;
  }

  const [optsRes, listRes] = await Promise.all([
    serverApiFetch('/api/v1/trainers-guides/options'),
    serverApiFetch('/api/v1/trainers-guides'),
  ]);
  if (!optsRes.ok || !listRes.ok) {
    return (
      <Alert tone="error">
        Unable to load Teaching Guide ({[optsRes.status, listRes.status].join('/')}).
      </Alert>
    );
  }

  const options = (await optsRes.json()) as {
    classes: Array<{ id: string; name: string; academicYearId: string }>;
    subjects: Array<{ id: string; code: string; name: string }>;
  };
  const list = (await listRes.json()) as {
    guides: Array<{
      id: string;
      classGroupId: string;
      className: string;
      subjectId: string;
      subjectCode: string;
      subjectName: string;
      topic: string;
      objectives: string | null;
      durationMinutes: number;
      bodyText: string;
      status: string;
      createdByName: string;
      createdAt: string;
      mine: boolean;
    }>;
  };

  return (
    <TrainersGuideClient
      isAdmin={me.roles.includes('school_admin')}
      classes={options.classes}
      subjects={options.subjects}
      initialGuides={list.guides}
    />
  );
}
