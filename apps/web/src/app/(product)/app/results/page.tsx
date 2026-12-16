import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ResultsClient } from './results-client';
import './released-performance.css';

export const dynamic = 'force-dynamic';

export default async function ResultsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canUse = me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!canUse) {
    return (
      <SchoolModuleShell
        kicker="Learning"
        title="Results"
        purpose="Term result snapshots for assigned offerings."
      >
        <Alert tone="error">
          Results require a school administrator or an active subject teaching assignment.
        </Alert>
      </SchoolModuleShell>
    );
  }

  const [offerRes, termRes] = await Promise.all([
    serverApiFetch('/api/v1/assessments/offerings'),
    serverApiFetch('/api/v1/school/academic-terms'),
  ]);
  if (!offerRes.ok || !termRes.ok) {
    return (
      <Alert tone="error">
        Unable to load results ({offerRes.status}/{termRes.status}).
      </Alert>
    );
  }
  const offerings = (await offerRes.json()) as {
    offerings: Array<{
      id: string;
      className: string;
      subjectCode: string;
      subjectName: string;
      academicYearId: string;
      academicYearName: string;
    }>;
  };
  const terms = (await termRes.json()) as {
    academicTerms: Array<{
      id: string;
      name: string;
      academicYearId: string;
      startsOn: string;
      endsOn: string;
    }>;
  };

  return (
    <SchoolModuleShell
      kicker="Learning"
      title="Results"
      purpose="Review completeness, then freeze draft snapshots. Missing scores stay blank. Weighted totals wait on an approved calculation policy."
      actions={[
        { href: '/app/assessments', label: 'Assessments', primary: true },
        { href: '/app/reports', label: 'Reports' },
      ]}
    >
      {offerings.offerings.length === 0 && !me.roles.includes('school_admin') ? (
        <Alert tone="error">
          You can only manage results for class-subject offerings with an active teaching
          assignment.
        </Alert>
      ) : (
        <ResultsClient offerings={offerings.offerings} terms={terms.academicTerms} />
      )}
    </SchoolModuleShell>
  );
}
