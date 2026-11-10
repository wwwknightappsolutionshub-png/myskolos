import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { LearningLibraryShell } from '@/components/dash/LearningLibraryShell';
import { TeachingSchemeClient } from './teaching-scheme-client';

export const dynamic = 'force-dynamic';

export default async function TeachingSchemePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const canWrite =
    me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!canWrite) {
    return (
      <LearningLibraryShell
        title="Teaching Scheme"
        lede="Staff teaching outlines for supervisor review. Your role cannot open this library."
      >
        <Alert tone="error">Teacher or school administrator access is required.</Alert>
      </LearningLibraryShell>
    );
  }

  const [listRes, optionsRes] = await Promise.all([
    serverApiFetch('/api/v1/teaching-schemes'),
    serverApiFetch('/api/v1/teaching-schemes/options'),
  ]);

  if (!listRes.ok || !optionsRes.ok) {
    return (
      <Alert tone="error">
        Unable to load Teaching Scheme ({[listRes.status, optionsRes.status].join('/')}).
      </Alert>
    );
  }

  const list = (await listRes.json()) as {
    schemes: Array<{
      id: string;
      title: string;
      classGroupId: string;
      className: string;
      subjectId: string;
      subjectCode: string;
      subjectName: string;
      academicYearId: string | null;
      academicYearName: string | null;
      sourceKind: string;
      bodyText: string | null;
      originalFilename: string | null;
      detectedMime: string | null;
      byteSize: number | null;
      hasFile: boolean;
      downloadable: boolean;
      scanStatus: string | null;
      status: string;
      reviewNote: string | null;
      reviewedAt: string | null;
      createdBy: string;
      createdByName: string;
      createdAt: string;
      updatedAt: string;
      submittedAt: string | null;
      mine: boolean;
    }>;
    libraryUsed: number;
    libraryCap: number;
  };
  const options = (await optionsRes.json()) as {
    classes: Array<{ id: string; name: string; academicYearId: string }>;
    subjects: Array<{ id: string; code: string; name: string }>;
    years: Array<{ id: string; name: string }>;
    libraryCap: number;
    libraryUsed: number;
  };

  return (
    <TeachingSchemeClient
      isAdmin={me.roles.includes('school_admin')}
      schemes={list.schemes}
      libraryUsed={list.libraryUsed}
      libraryCap={list.libraryCap}
      classes={options.classes}
      subjects={options.subjects}
      years={options.years}
    />
  );
}
