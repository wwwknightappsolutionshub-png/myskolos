import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { LedgerClient } from './ledger-client';

export const dynamic = 'force-dynamic';

function canLedger(roles: string[]): boolean {
  return roles.includes('school_admin') || roles.includes('bursar') || roles.includes('accounts');
}

export default async function FeesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!canLedger(me.roles)) {
    return (
      <SchoolModuleShell
        title="Accounts Hub"
        purpose="Collections, catalog, expenses and payroll live in Accounts & Ledger."
      >
        <Alert tone="error">school_admin, bursar, or accounts is required.</Alert>
      </SchoolModuleShell>
    );
  }

  const [yearRes, termRes, classRes, gradeRes, studentRes] = await Promise.all([
    serverApiFetch('/api/v1/school/academic-years'),
    serverApiFetch('/api/v1/school/academic-terms'),
    serverApiFetch('/api/v1/school/classes'),
    serverApiFetch('/api/v1/school/grade-levels'),
    serverApiFetch('/api/v1/students?limit=100'),
  ]);
  if (!yearRes.ok || !termRes.ok || !classRes.ok || !gradeRes.ok || !studentRes.ok) {
    return (
      <Alert tone="error">
        Unable to load Accounts & Ledger ({yearRes.status}/{termRes.status}/{classRes.status}/
        {gradeRes.status}/{studentRes.status}).
      </Alert>
    );
  }
  const years = (await yearRes.json()) as {
    academicYears: Array<{ id: string; name: string; isCurrent?: boolean }>;
  };
  const terms = (await termRes.json()) as {
    academicTerms: Array<{
      id: string;
      name: string;
      academicYearId: string;
      isCurrent?: boolean;
    }>;
  };
  const classes = (await classRes.json()) as {
    classes: Array<{ id: string; name: string; academicYearId: string }>;
  };
  const grades = (await gradeRes.json()) as {
    gradeLevels: Array<{ id: string; displayName: string }>;
  };
  const studentBody = (await studentRes.json()) as {
    students: Array<{ id: string; givenName: string; familyName: string; admissionNumber?: string }>;
  };
  const { tab } = await searchParams;
  const initialTab =
    tab === 'hub' ||
    tab === 'invoices' ||
    tab === 'charges' ||
    tab === 'debtors' ||
    tab === 'catalog' ||
    tab === 'discounts' ||
    tab === 'expenses' ||
    tab === 'journals' ||
    tab === 'chart'
      ? tab
      : 'hub';

  return (
    <SchoolModuleShell
      title="Accounts Hub"
      purpose="Collections, catalog, expenses and payroll live here. Posted amounts stay as they were recorded."
    >
      <LedgerClient
        years={years.academicYears}
        terms={terms.academicTerms}
        classes={classes.classes}
        gradeLevels={grades.gradeLevels}
        students={studentBody.students ?? []}
        roles={me.roles}
        accountId={me.accountId}
        initialTab={initialTab}
      />
    </SchoolModuleShell>
  );
}
