import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ApplicationDetailClient } from './application-detail-client';

export const dynamic = 'force-dynamic';

export default async function ApplicationDetailPage({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { applicationId } = await params;

  const [appRes, classesRes] = await Promise.all([
    serverApiFetch(`/api/v1/admissions/applications/${applicationId}`),
    serverApiFetch('/api/v1/school/classes'),
  ]);
  if (!appRes.ok) {
    return (
      <Alert tone="error">Application was not found or is not available in this school.</Alert>
    );
  }
  const payload = (await appRes.json()) as {
    documents?: Array<{
      id: string;
      documentNumber: string;
      title: string;
      originalFilename: string;
      lifecycle: string;
      scanStatus: string;
      downloadable: boolean;
    }>;
    application: {
      id: string;
      applicationNumber: string;
      academicYearId: string;
      givenName: string;
      familyName: string;
      preferredName: string | null;
      dateOfBirth: string;
      status: string;
      decisionReason: string | null;
      studentId: string | null;
      guardian: {
        givenName: string;
        familyName: string;
        email: string | null;
        phone: string | null;
      } | null;
      guardianRelationship: string | null;
    };
  };
  const classes = classesRes.ok
    ? ((await classesRes.json()) as {
        classes: Array<{ id: string; name: string; academicYearId: string }>;
      })
    : { classes: [] };

  return (
    <SchoolModuleShell
      title={`Application ${payload.application.applicationNumber}`}
      purpose={`${payload.application.givenName} ${payload.application.familyName} · ${payload.application.status}`}
      actions={[{ href: '/app/admissions', label: 'Admissions' }]}
    >
      <ApplicationDetailClient
        canEdit={me.roles.includes('school_admin')}
        application={payload.application}
        initialDocuments={payload.documents ?? []}
        classes={classes.classes.filter(
          (c) => c.academicYearId === payload.application.academicYearId,
        )}
      />
    </SchoolModuleShell>
  );
}
