import { redirect } from 'next/navigation';
import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import {
  DashBoard,
  DashWorkbench,
} from '@/components/dash/DashLayout';
import { OnboardingStatus } from '@/components/dash/OnboardingStatus';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { dayGreeting } from '@/lib/greeting';
import { staffHomeKicker, staffHomePurpose } from './portal/staff/about-me-copy';
import { RoleDeskCards } from '@/components/dash/RoleDeskCards';
import {
  FINANCE_DESK_CARDS,
  FORM_CLASS_DESK_CARD,
  LIBRARY_DESK_CARDS,
  MEDICS_DESK_CARDS,
  STORE_DESK_CARDS,
  TEACHER_DESK_CARDS,
  TRANSPORT_DESK_CARDS,
} from '@/lib/role-desk';
import { HostelsClient } from './facilities/hostels/hostels-client';
import { isStorekeeperDesk } from '@/lib/staff-desk';
import { AdminBrief, type AdminBriefOverview } from './admin-brief';
import { HomeBoardView, type HomeBoardData } from './home-board';
import { RevenueTrajectoryPanel, type HubSnapshot } from './fees/finance-dashboard';

export const dynamic = 'force-dynamic';

function formatKobo(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

type SetupChecklistItem = {
  code: string;
  title: string;
  status: 'complete' | 'incomplete' | 'deferred';
  requiredForPilot: boolean;
  detail: string;
  urgency: 'green' | 'orange' | 'red';
  urgencyLabel: string;
  daysOpen: number;
};

type AdminOverview = AdminBriefOverview & {
  studentsTotal: number;
  staffActive: number;
  applicationsOpen: number;
  attendanceSessionsToday: number;
  invoicesIssued: number;
  invoicesOutstandingKobo: number;
  announcementsPublished: number;
  schoolAccounts: number;
  home?: HomeBoardData;
};

type TeacherDashContext = {
  teachingAssignmentCount: number;
  formClassAssignments: Array<{
    id: string;
    className: string;
    academicYearName: string;
    status: string;
  }>;
  home?: HomeBoardData;
};

type HomeNote = { title: string; createdAt: string; href: string | null };

export default async function AppHomePage() {
  const me = await fetchMeServer();
  if (!me) {
    return <Alert tone="error">Session required.</Alert>;
  }

  const isAdmin = me.roles.includes('school_admin');
  const isTeacher = me.roles.includes('teacher');
  const isParent = me.roles.includes('parent');
  const isStudent = me.roles.includes('student');
  if ((isParent || isStudent) && !isAdmin && !isTeacher) {
    redirect('/app/portal');
  }

  const isFinance =
    !isAdmin && (me.roles.includes('bursar') || me.roles.includes('accounts'));
  const isDriver = me.roles.includes('driver');
  const isBusCoordinator = me.roles.includes('bus_coordinator');
  const isHouseMaster = me.roles.includes('house_master');
  const isHouseMasterOnly = isHouseMaster && !isAdmin && !isTeacher && !isParent && !isStudent;
  const isTransportCrew =
    (isDriver || isBusCoordinator) && !isAdmin && !isTeacher && !isHouseMaster;
  const isHealthOfficerOnly =
    me.roles.includes('health_officer') && !isAdmin && !isTeacher && !isParent && !isStudent;
  const isLibrarianOnly =
    me.roles.includes('librarian') && !isAdmin && !isTeacher && !isParent && !isStudent;
  const isStorekeeperOnly = isStorekeeperDesk(me.roles);
  let sosBanner: string | null = null;
  if (isAdmin || isDriver || isBusCoordinator) {
    const sosRes = await serverApiFetch('/api/v1/transport/sos/status');
    if (sosRes.ok) {
      const body = (await sosRes.json()) as { banner?: string | null };
      sosBanner = body.banner ?? null;
    }
  }

  let overview: AdminOverview | null = null;
  let overviewError: string | null = null;
  let onboardingChecklist: SetupChecklistItem[] | null = null;
  let openDisputes: Array<{
    ticketNumber: string;
    staffName: string;
    runNumber: string;
    reason: string;
  }> = [];

  if (isAdmin) {
    const [overviewRes, setupRes, disputeRes] = await Promise.all([
      serverApiFetch('/api/v1/school/dashboard/overview'),
      serverApiFetch('/api/v1/school/setup'),
      serverApiFetch('/api/v1/payroll/disputes'),
    ]);
    if (overviewRes.ok) {
      const body = (await overviewRes.json()) as { overview: AdminOverview };
      overview = body.overview;
    } else {
      overviewError = `Overview unavailable (${overviewRes.status}).`;
    }
    if (setupRes.ok) {
      const body = (await setupRes.json()) as {
        tenantId: string;
        checklist: SetupChecklistItem[];
      };
      if (body.tenantId === me.tenantId) {
        onboardingChecklist = body.checklist ?? [];
      }
    }
    if (disputeRes.ok) {
      const body = (await disputeRes.json()) as {
        disputes?: Array<{
          ticketNumber: string;
          staffName: string;
          runNumber: string;
          reason: string;
        }>;
      };
      openDisputes = body.disputes ?? [];
    }
  }

  let teacherCtx: TeacherDashContext | null = null;
  let financeHub: HubSnapshot | null = null;

  if (isFinance) {
    const [yearRes, termRes] = await Promise.all([
      serverApiFetch('/api/v1/school/academic-years'),
      serverApiFetch('/api/v1/school/academic-terms'),
    ]);
    if (yearRes.ok && termRes.ok) {
      const years = (await yearRes.json()) as {
        academicYears: Array<{ id: string; isCurrent?: boolean }>;
      };
      const terms = (await termRes.json()) as {
        academicTerms: Array<{ id: string; academicYearId: string; isCurrent?: boolean }>;
      };
      const year =
        years.academicYears.find((y) => y.isCurrent) ?? years.academicYears[0] ?? null;
      const term =
        (year
          ? terms.academicTerms.find((t) => t.academicYearId === year.id && t.isCurrent)
          : null) ??
        (year ? terms.academicTerms.find((t) => t.academicYearId === year.id) : null) ??
        terms.academicTerms[0] ??
        null;
      if (year && term) {
        const hubRes = await serverApiFetch(
          `/api/v1/ledger/hub?academicYearId=${encodeURIComponent(year.id)}&academicTermId=${encodeURIComponent(term.id)}`,
        );
        if (hubRes.ok) {
          const body = (await hubRes.json()) as { hub: HubSnapshot };
          financeHub = body.hub;
        }
      }
    }
  }

  let homeNotes: HomeNote[] = [];
  if (isAdmin || (isTeacher && !isAdmin)) {
    const noteRes = await serverApiFetch('/api/v1/notifications');
    if (noteRes.ok) {
      const body = (await noteRes.json()) as {
        notifications?: Array<{ title?: string; createdAt?: string; href?: string | null }>;
      };
      homeNotes = (body.notifications ?? []).slice(0, 4).map((note) => ({
        title: note.title ?? 'Notification',
        createdAt: note.createdAt ?? '',
        href: note.href ?? null,
      }));
    }
  }

  if (isTeacher && !isAdmin) {
    const res = await serverApiFetch('/api/v1/school/dashboard/teacher');
    if (res.ok) {
      const body = (await res.json()) as { context: TeacherDashContext };
      teacherCtx = body.context;
    }
  }

  const schoolLabel = me.schoolName?.trim() || 'School';
  const roleKicker = isParent
    ? 'Family overview'
    : isStudent
      ? 'Student dashboard'
      : staffHomeKicker(me.roles, schoolLabel);
  const title = dayGreeting(me.displayName);

  const purpose = isParent
    ? 'Guardians see linked children only — never by matching name or email.'
    : isStudent
      ? 'Your own permitted records. Draft results and other students stay out of reach.'
      : staffHomePurpose(me.roles);

  const adminDestinations = [
    { href: '/app/setup', label: 'School setup', detail: 'Years, terms, classes' },
    { href: '/app/students', label: 'Students', detail: 'Enrolment records' },
    { href: '/app/guardians', label: 'Guardians', detail: 'Family links' },
    { href: '/app/fees', label: 'Accounts & Ledger', detail: 'Accounts Hub' },
    { href: '/app/payroll', label: 'Payroll', detail: 'PAYE, approve, transfer' },
    { href: '/app/attendance', label: 'Attendance', detail: 'Daily sessions' },
    { href: '/app/users', label: 'School users', detail: 'Local accounts' },
  ];

  const familyDestinations = [
    { href: '/app/portal', label: 'Dashboard', detail: 'Linked children' },
    { href: '/app/account', label: 'My account', detail: 'Security & MFA' },
  ];

  const studentDestinations = [
    { href: '/app/portal', label: 'Dashboard', detail: 'Your records' },
    { href: '/app/account', label: 'My account', detail: 'Security & MFA' },
  ];

  const attention: Array<{ href: string; label: string; detail: string }> = [];
  if (isAdmin && onboardingChecklist) {
    for (const item of onboardingChecklist) {
      if (!item.requiredForPilot || item.status === 'complete') continue;
      attention.push({
        href:
          item.code === 'school_profile'
            ? '/app/setup?step=profile'
            : item.code === 'campus'
              ? '/app/setup?step=campuses'
              : item.code === 'academic_year'
                ? '/app/setup?step=year'
                : '/app/setup',
        label: `${item.title} needs attention`,
        detail: item.detail,
      });
    }
  }
  if (isAdmin && overview) {
    if (overview.applicationsOpen > 0) {
      attention.push({
        href: '/app/admissions',
        label: `${overview.applicationsOpen} open application${overview.applicationsOpen === 1 ? '' : 's'}`,
        detail: 'Admissions queue for this school',
      });
    }
    if (overview.invoicesOutstandingKobo > 0) {
      attention.push({
        href: '/app/fees',
        label: `${formatKobo(overview.invoicesOutstandingKobo)} outstanding`,
        detail: 'Issued invoices still unpaid',
      });
    }
  }
  if (isTeacher && !isAdmin && (teacherCtx?.formClassAssignments?.length ?? 0) === 0) {
    attention.push({
      href: '/app/portal/staff',
      label: 'No active form-class assignment',
      detail: 'Form-class tools stay hidden until assigned',
    });
  }

  if (isStorekeeperOnly) {
    return (
      <SchoolModuleShell
        kicker="Store dashboard"
        title={dayGreeting(me.displayName)}
        purpose={staffHomePurpose(me.roles)}
        actions={[
          { href: '/app/payroll', label: 'Payslip' },
          { href: '/app/portal/staff', label: 'About Me', primary: true },
        ]}
      >
        <RoleDeskCards cards={STORE_DESK_CARDS} label="Store tools" />
      </SchoolModuleShell>
    );
  }

  if (isHouseMasterOnly) {
    return (
      <SchoolModuleShell
        kicker="Hostel dashboard"
        title={dayGreeting(me.displayName)}
        purpose={staffHomePurpose(me.roles)}
        pageClass="ms-ov--house"
        actions={[
          { href: '/app/payroll', label: 'Payslip' },
          { href: '/app/portal/staff', label: 'About Me', primary: true },
        ]}
      >
        <HostelsClient roles={me.roles} initialTab="hub" />
      </SchoolModuleShell>
    );
  }

  if (isHealthOfficerOnly) {
    return (
      <SchoolModuleShell
        kicker="Clinic dashboard"
        title={dayGreeting(me.displayName)}
        purpose={staffHomePurpose(me.roles)}
        pageClass="ms-ov--medics"
        actions={[
          { href: '/app/payroll', label: 'Payslip' },
          { href: '/app/portal/staff', label: 'About Me', primary: true },
        ]}
      >
        <RoleDeskCards cards={MEDICS_DESK_CARDS} label="Clinic tools" />
      </SchoolModuleShell>
    );
  }

  if (isLibrarianOnly) {
    return (
      <SchoolModuleShell
        kicker="Library dashboard"
        title={dayGreeting(me.displayName)}
        purpose={staffHomePurpose(me.roles)}
        actions={[
          { href: '/app/payroll', label: 'Payslip' },
          { href: '/app/portal/staff', label: 'About Me', primary: true },
        ]}
      >
        <RoleDeskCards cards={LIBRARY_DESK_CARDS} label="Library tools" />
      </SchoolModuleShell>
    );
  }

  if (isTransportCrew) {
    return (
      <SchoolModuleShell
        kicker="Transport dashboard"
        title={dayGreeting(me.displayName)}
        purpose="Open a transport tool. Hostels and boarders stay off this role."
        pageClass="ms-ov--transport"
        actions={[
          { href: '/app/payroll', label: 'Payslip' },
          { href: '/app/portal/staff', label: 'About Me', primary: true },
        ]}
      >
        {sosBanner ? <Alert tone="info">{sosBanner}</Alert> : null}
        <RoleDeskCards cards={TRANSPORT_DESK_CARDS} label="Transport tools" />
      </SchoolModuleShell>
    );
  }

  if (isTeacher && !isAdmin) {
    const teacherCards = [
      ...TEACHER_DESK_CARDS,
      ...(teacherCtx?.formClassAssignments?.some((a) => a.status === 'active')
        ? [FORM_CLASS_DESK_CARD]
        : []),
    ];
    return (
      <SchoolModuleShell
        kicker={roleKicker}
        title={title}
        purpose={purpose}
        actions={[
          { href: '/app/portal/staff', label: 'About Me' },
          { href: '/app/attendance', label: 'Attendance', primary: true },
        ]}
      >
        <RoleDeskCards cards={teacherCards} label="Teaching tools" />
        {teacherCtx?.home ? (
          <HomeBoardView audience="teacher" home={teacherCtx.home} notifications={homeNotes} />
        ) : (
          <Alert tone="error">Class overview is unavailable.</Alert>
        )}
        <DashBoard title="Form-class assignments" subtitle="Active assignment only">
          {(teacherCtx?.formClassAssignments?.length ?? 0) > 0 ? (
            <ul className="ms-ov-grant-feed">
              {teacherCtx!.formClassAssignments.map((row) => (
                <li key={row.id}>
                  <strong>
                    {row.className} · {row.academicYearName}
                  </strong>
                  <span className="ms-ov-grant-meta">{row.status}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ms-ov-quiet">No active form-teacher assignment.</p>
          )}
        </DashBoard>
      </SchoolModuleShell>
    );
  }

  if (isFinance) {
    return (
      <SchoolModuleShell
        kicker={roleKicker}
        title={title}
        purpose={purpose}
        actions={[
          { href: '/app/payroll', label: 'Payroll' },
          { href: '/app/fees', label: 'Accounts Hub', primary: true },
        ]}
      >
        <RoleDeskCards cards={FINANCE_DESK_CARDS} label="Accounts tools" />
        {financeHub ? <RevenueTrajectoryPanel hub={financeHub} /> : null}
      </SchoolModuleShell>
    );
  }

  if (isAdmin) {
    return (
      <>
        {overviewError ? <Alert tone="error">{overviewError}</Alert> : null}
        {overview ? (
          <>
            <AdminBrief
              displayName={me.displayName}
              schoolName={schoolLabel}
              overview={overview}
              checklist={onboardingChecklist ?? []}
              sosBanner={sosBanner}
              openDisputes={openDisputes}
            />
            {overview.home ? (
              <HomeBoardView audience="admin" home={overview.home} notifications={homeNotes} />
            ) : (
              <Alert tone="error">The school overview did not include the home figures.</Alert>
            )}
          </>
        ) : null}
      </>
    );
  }

  return (
    <SchoolModuleShell
      kicker={roleKicker}
      title={title}
      purpose={purpose}
      actions={
        isAdmin
          ? [
              {
                href: '/app/setup',
                label: 'School setup',
                primary: Boolean(
                  onboardingChecklist?.some(
                    (c) => c.requiredForPilot && c.status !== 'complete',
                  ),
                ),
              },
              {
                href: '/app/students',
                label: 'Students',
                primary: !onboardingChecklist?.some(
                  (c) => c.requiredForPilot && c.status !== 'complete',
                ),
              },
            ]
          : isTeacher
            ? [
                { href: '/app/portal/staff', label: 'About Me' },
                { href: '/app/attendance', label: 'Attendance', primary: true },
              ]
            : isFinance
              ? [
                  { href: '/app/payroll', label: 'Payroll' },
                  { href: '/app/fees', label: 'Accounts Hub', primary: true },
                ]
              : [{ href: '/app/portal', label: 'Open portal', primary: true }]
      }
      stats={
        isAdmin && overview
          ? [
              {
                label: 'Active students',
                value: String(overview.studentsActive),
                note: `${overview.studentsTotal} total`,
              },
              {
                label: 'Active staff',
                value: String(overview.staffActive),
              },
              {
                label: 'Open applications',
                value: String(overview.applicationsOpen),
              },
              {
                label: 'Attendance today',
                value: String(overview.attendanceSessionsToday),
              },
              {
                label: 'Outstanding fees',
                value: formatKobo(overview.invoicesOutstandingKobo),
                note: `${overview.invoicesIssued} issued`,
                textValue: true,
              },
            ]
          : isTeacher && !isAdmin
            ? [
                {
                  label: 'Teaching assignments',
                  value: String(teacherCtx?.teachingAssignmentCount ?? '—'),
                },
                {
                  label: 'Form classes',
                  value: String(
                    teacherCtx?.formClassAssignments?.filter((a) => a.status === 'active')
                      .length ?? 0,
                  ),
                },
              ]
            : isFinance && financeHub
              ? [
                  {
                    label: 'Invoiced',
                    value: formatKobo(financeHub.invoicedKobo),
                    textValue: true,
                  },
                  {
                    label: 'Collected',
                    value: formatKobo(financeHub.collectedKobo),
                    note: `${financeHub.collectionRatePercent}%`,
                    textValue: true,
                  },
                  {
                    label: 'Outstanding',
                    value: formatKobo(financeHub.outstandingKobo),
                    textValue: true,
                  },
                ]
              : undefined
      }
      attention={attention}
      destinations={
        isAdmin
          ? adminDestinations
          : isParent
            ? familyDestinations
            : studentDestinations
      }
    >
      {sosBanner ? <Alert tone="info">{sosBanner}</Alert> : null}
      {isAdmin && onboardingChecklist ? (
        <OnboardingStatus checklist={onboardingChecklist} displayName={me.displayName} />
      ) : null}

      <Alert>
        Tenant <code>{me.tenantId}</code> is bound to this host session. Navigation is a convenience
        only; every record is still authorised on the server.
      </Alert>

      {isAdmin && overviewError ? <Alert tone="error">{overviewError}</Alert> : null}

      {isAdmin && overview ? (
        <DashWorkbench>
          <DashBoard title="People & learning" subtitle="Counts from this school database">
            <ul className="ms-ov-signal-list">
              <li>
                <span className="ms-ov-metric-label">Published notices</span>
                <strong>{overview.announcementsPublished}</strong>
              </li>
              <li>
                <span className="ms-ov-metric-label">School accounts</span>
                <strong>{overview.schoolAccounts}</strong>
              </li>
            </ul>
          </DashBoard>
          <DashBoard title="Quick paths" subtitle="Common admin next steps" href="/app/users" linkLabel="Users">
            <p className="ms-ov-quiet">
              Continue with setup, students/guardians, or school users. Portal accounts are granted
              from a student record, not by public registration.
            </p>
          </DashBoard>
        </DashWorkbench>
      ) : null}
    </SchoolModuleShell>
  );
}
