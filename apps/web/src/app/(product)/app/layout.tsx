import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { type NavIconName, type NavItem } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { LogoutButton } from './logout-button';
import { NotificationBell } from './notification-bell';
import { SchoolAppShell } from './school-app-shell';
import { BranchSwitcher } from './branch-switcher';
import { FAMILY_TOOL_PAGES } from '@/lib/family-tools';
import { HOSTEL_DESK_CARDS, LIBRARY_DESK_CARDS, MEDICS_DESK_CARDS } from '@/lib/role-desk';
import { isStorekeeperDesk } from '@/lib/staff-desk';
import { SessionIdleMonitor } from '@/components/session-idle-monitor';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

function section(label: string): NavItem {
  return { kind: 'section', label };
}

function link(href: string, label: string, icon: NavIconName, badge?: number): NavItem {
  return badge && badge > 0 ? { href, label, icon, badge } : { href, label, icon };
}

function disabledLink(label: string, icon: NavIconName): NavItem {
  return { label, icon, disabled: true };
}

function staffPortalNav(unread: number, unreadMessages: number): NavItem[] {
  return [
    section('My Portal'),
    link('/app/portal/staff', 'About Me', 'portal'),
    link('/app/payroll', 'Payslip', 'payroll'),
    section('Ops'),
    link('/app/messages', 'Messages', 'chat', unreadMessages),
    link('/app/notifications', 'Notifications', 'bell', unread),
    link('/app/account', 'My account', 'shield'),
  ];
}

function facilitiesNav(roles: string[]): NavItem[] {
  const transportCrew =
    (roles.includes('driver') || roles.includes('bus_coordinator')) &&
    !roles.includes('school_admin') &&
    !roles.includes('house_master');
  if (transportCrew) {
    return [];
  }
  const healthOnly =
    roles.includes('health_officer') &&
    !roles.includes('school_admin') &&
    !roles.includes('house_master') &&
    !roles.includes('driver') &&
    !roles.includes('bus_coordinator');
  const storeLive =
    roles.includes('school_admin') ||
    roles.includes('storekeeper') ||
    roles.includes('parent') ||
    roles.includes('student');
  const medicsLive =
    roles.includes('school_admin') ||
    roles.includes('health_officer') ||
    roles.includes('teacher');
  const hideTransport =
    (roles.includes('house_master') || roles.includes('storekeeper')) &&
    !roles.includes('school_admin');
  if (healthOnly) {
    return [
      section('Facilities'),
      link('/app/facilities/hostels', 'Hostels', 'layers'),
      link('/app/facilities/boarders', 'Boarders', 'students'),
      medicsLive ? link('/app/facilities/medics', 'Medics', 'health') : disabledLink('Medics', 'health'),
    ];
  }
  return [
    section('Facilities'),
    ...(hideTransport ? [] : [link('/app/facilities/transport', 'Transport', 'ops')]),
    link('/app/facilities/hostels', 'Hostels', 'layers'),
    link('/app/facilities/boarders', 'Boarders', 'layers'),
    roles.includes('school_admin') || roles.includes('librarian')
      ? link('/app/library', 'Library', 'documents')
      : disabledLink('Library', 'documents'),
    storeLive ? link('/app/facilities/store', 'Store', 'fees') : disabledLink('Store', 'fees'),
    ...(roles.includes('school_admin')
      ? [link('/app/facilities/store?tab=assets', 'Assets', 'staff')]
      : []),
    medicsLive ? link('/app/facilities/medics', 'Medics', 'health') : disabledLink('Medics', 'health'),
  ];
}

async function teacherHasFormClass(): Promise<boolean> {
  const res = await serverApiFetch('/api/v1/school/dashboard/teacher');
  if (!res.ok) return false;
  const body = (await res.json()) as {
    context?: { formClassAssignments?: Array<{ status: string }> };
  };
  return (body.context?.formClassAssignments ?? []).some((a) => a.status === 'active');
}

async function loadUnreadBadges(): Promise<{ unread: number; unreadMessages: number }> {
  const res = await serverApiFetch('/api/v1/notifications');
  if (!res.ok) return { unread: 0, unreadMessages: 0 };
  const body = (await res.json()) as { unread?: number; unreadMessages?: number };
  return {
    unread: Number(body.unread ?? 0),
    unreadMessages: Number(body.unreadMessages ?? 0),
  };
}

async function navForRoles(
  roles: string[],
  badges: { unread: number; unreadMessages: number },
): Promise<NavItem[]> {
  const isAdmin = roles.includes('school_admin');
  const isTeacher = roles.includes('teacher');
  const isParent = roles.includes('parent');
  const isStudent = roles.includes('student');
  const isFinance = roles.includes('bursar') || roles.includes('accounts');
  const isDriver = roles.includes('driver');
  const isBusCoordinator = roles.includes('bus_coordinator');
  const isHouseMaster = roles.includes('house_master');
  const isHealthOfficerOnly =
    roles.includes('health_officer') && !isAdmin && !isTeacher && !isParent && !isStudent;
  const isLibrarianOnly =
    roles.includes('librarian') && !isAdmin && !isTeacher && !isParent && !isStudent;
  const { unread, unreadMessages } = badges;

  const familyToolLinks: NavItem[] = FAMILY_TOOL_PAGES.map((tool) =>
    link(`/app/family/${tool.slug}`, tool.label, tool.icon),
  );

  const transportCrew =
    (isDriver || isBusCoordinator) && !isAdmin && !isTeacher && !isHouseMaster;
  const isHouseMasterOnly = isHouseMaster && !isAdmin && !isTeacher;
  const storekeeperDesk = isStorekeeperDesk(roles);
  const nav: NavItem[] = [
    link(
      '/app',
      transportCrew ||
        isHealthOfficerOnly ||
        isLibrarianOnly ||
        isHouseMasterOnly ||
        storekeeperDesk
        ? 'Dashboard'
        : 'Home',
      'home',
    ),
  ];

  if (isAdmin) {
    nav.push(
      section('Institution'),
      link('/app/setup', 'School setup', 'setup'),
      link('/app/admissions', 'Admissions', 'admissions'),
      link('/app/students', 'Students', 'students'),
      link('/app/academics', 'Academics', 'academics'),
      link('/app/guardians', 'Guardians', 'portal'),
      link('/app/pupils-id', 'Pupils ID', 'students'),
      link('/app/staff-id', 'Staff ID', 'staff'),
      section('Learning'),
      link('/app/attendance', 'Attendance', 'attendance'),
      link('/app/assignments', 'Assignments', 'assignments'),
      link('/app/assessments', 'Assessments', 'assessments'),
      link('/app/timesheet', 'Timesheet', 'academics'),
      link('/app/homework', 'Homework', 'assignments'),
      link('/app/teaching-scheme', 'Teaching Scheme', 'documents'),
      link('/app/trainers-guide', 'Teaching Guide', 'academics'),
      link('/app/questions-archive', 'Questions Archive', 'assessments'),
      link('/app/exam-page', 'Exam Page', 'results'),
      link('/app/cbt', 'CBT', 'assessments'),
      link('/app/results', 'Results', 'results'),
      section('Grading & Results'),
      link('/app/grades-logbook', 'Grades Logbook', 'assessments'),
      link('/app/report-cards', 'Report Cards', 'reports'),
      link('/app/result-checker', 'Result Checker', 'results'),
      section('People & money'),
      link('/app/staff', 'Staff', 'staff'),
      link('/app/hr-leave', 'Leave', 'staff'),
      link('/app/behaviour', 'Behaviour', 'behaviour'),
      link('/app/fees', 'Accounts & Ledger', 'fees'),
      link('/app/payments', 'Payments', 'fees'),
      link('/app/payroll', 'Payroll', 'payroll'),
      link('/app/users', 'School users', 'grants'),
      ...facilitiesNav(roles),
      section('Ops'),
      link('/app/calendar', 'Calendar', 'academics'),
      link('/app/announcements', 'Announcements', 'megaphone'),
      link('/app/messages', 'Messages', 'chat', unreadMessages),
      link('/app/notifications', 'Notifications', 'bell', unread),
      link('/app/documents', 'Documents', 'documents'),
      link('/app/imports', 'Imports', 'imports'),
      link('/app/reports', 'Reports & Performance', 'reports'),
      link('/app/account', 'My account', 'shield'),
      link('/app/control-centre', 'Settings', 'settings'),
    );
    return nav;
  }

  if (isFinance) {
    nav.push(
      section('Accounts & Ledger'),
      link('/app/fees', 'Accounts & Ledger', 'fees'),
      link('/app/payments', 'Payments', 'fees'),
      link('/app/payroll', 'Payroll', 'payroll'),
      link('/app/students', 'Students', 'students'),
      link('/app/reports', 'Reports', 'reports'),
      section('Ops'),
      link('/app/calendar', 'Calendar', 'academics'),
      link('/app/announcements', 'Announcements', 'megaphone'),
      link('/app/notifications', 'Notifications', 'bell', unread),
      link('/app/account', 'My account', 'shield'),
    );
    return nav;
  }

  if (isTeacher) {
    const showForm = await teacherHasFormClass();
    nav.push(
      section('Learning'),
      link('/app/attendance', 'Attendance', 'attendance'),
      link('/app/homework', 'Homework', 'assignments'),
      link('/app/assignments', 'Assignments', 'assignments'),
      link('/app/assessments', 'Assessments', 'assessments'),
      link('/app/teaching-scheme', 'Teaching Scheme', 'documents'),
      link('/app/trainers-guide', 'Teaching Guide', 'academics'),
      link('/app/questions-archive', 'Questions Archive', 'assessments'),
      link('/app/exam-page', 'Exam Page', 'results'),
      link('/app/cbt', 'CBT', 'assessments'),
      link('/app/results', 'Results', 'results'),
      section('Grading & Results'),
      link('/app/grades-logbook', 'Grades Logbook', 'assessments'),
      link('/app/report-cards', 'Report Cards', 'reports'),
      link('/app/result-checker', 'Result Checker', 'results'),
      link('/app/reports', 'Reports & Performance', 'reports'),
    );
    if (showForm) {
      nav.push(link('/app/form-class', 'Form class', 'students'));
    }
    nav.push(...facilitiesNav(roles));
    nav.push(
      section('My Portal'),
      link('/app/portal/staff', 'About Me', 'portal'),
      link('/app/hr-leave', 'Leave', 'staff'),
      link('/app/behaviour', 'Behaviour', 'behaviour'),
      link('/app/payroll', 'Payslip', 'payroll'),
      section('Ops'),
      link('/app/calendar', 'Calendar', 'academics'),
      link('/app/announcements', 'Announcements', 'megaphone'),
      link('/app/messages', 'Messages', 'chat', unreadMessages),
      link('/app/notifications', 'Notifications', 'bell', unread),
      link('/app/account', 'My account', 'shield'),
    );
    return nav;
  }

  if (isParent) {
    return [
      link('/app/portal', 'Dashboard', 'home'),
      section('Family'),
      ...familyToolLinks,
      section('Ops'),
      link('/app/announcements', 'Announcements', 'megaphone'),
      link('/app/messages', 'Messages', 'chat', unreadMessages),
      link('/app/notifications', 'Notifications', 'bell', unread),
      link('/app/account', 'My account', 'shield'),
    ];
  }

  if (isStudent) {
    return [
      link('/app/portal', 'Dashboard', 'home'),
      link('/app/cbt', 'CBT', 'assessments'),
      section('Family'),
      ...familyToolLinks,
      section('Ops'),
      link('/app/announcements', 'Announcements', 'megaphone'),
      link('/app/messages', 'Messages', 'chat', unreadMessages),
      link('/app/notifications', 'Notifications', 'bell', unread),
      link('/app/account', 'My account', 'shield'),
    ];
  }

  if (isHouseMasterOnly) {
    nav.push(
      section('Hostels'),
      ...HOSTEL_DESK_CARDS.map((card) => link(card.href, card.label, card.icon)),
      link('/app/calendar', 'Calendar', 'academics'),
      link('/app/announcements', 'Announcements', 'megaphone'),
      ...staffPortalNav(unread, unreadMessages),
    );
    return nav;
  }

  if (storekeeperDesk) {
    nav.push(
      section('Store'),
      link('/app/facilities/store', 'Store', 'fees'),
      ...staffPortalNav(unread, unreadMessages),
    );
    return nav;
  }

  if (isHealthOfficerOnly) {
    nav.push(
      section('Medics'),
      ...MEDICS_DESK_CARDS.map((card) => link(card.href, card.label, card.icon)),
      link('/app/behaviour', 'Behaviour records', 'behaviour'),
      link('/app/reports', 'Reports', 'reports'),
      section('Facilities'),
      link('/app/facilities/hostels', 'Hostels', 'layers'),
      link('/app/facilities/boarders', 'Boarders', 'students'),
      ...staffPortalNav(unread, unreadMessages),
    );
    return nav;
  }

  if (isLibrarianOnly) {
    nav.push(
      section('Library'),
      ...LIBRARY_DESK_CARDS.map((card) => link(card.href, card.label, card.icon)),
      link('/app/reports', 'Reports', 'reports'),
      ...staffPortalNav(unread, unreadMessages),
    );
    return nav;
  }

  if (isDriver || isBusCoordinator) {
    nav.push(...staffPortalNav(unread, unreadMessages));
    return nav;
  }

  nav.push(link('/app/account', 'My account', 'shield'));
  return nav;
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const me = await fetchMeServer();
  if (!me) {
    redirect('/welcome?next=/app');
  }

  const enrollmentRequired =
    me.authLevel === 'enrollment_required' || me.status === 'enrollment_required';
  const sessionIdleMinutes = Number(process.env.SESSION_IDLE_TIMEOUT_MINUTES ?? 5);

  if (enrollmentRequired) {
    return (
      <SchoolAppShell
        nav={[{ href: '/app/security/mfa', label: 'Authenticator setup', icon: 'shield' }]}
        brand="MySkolOS"
        autoHide
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            marginBottom: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <p style={{ margin: 0, color: 'var(--ms-muted)' }}>
            Signed in as <strong>{me.displayName}</strong> — authenticator setup required
          </p>
          <LogoutButton />
        </div>
        <SessionIdleMonitor
          idleMinutes={sessionIdleMinutes}
          logoutPath="/auth/logout"
          signInPath="/welcome"
        />
        {children}
      </SchoolAppShell>
    );
  }

  const badges = await loadUnreadBadges();
  const nav = await navForRoles(me.roles, badges);

  return (
    <SchoolAppShell nav={nav} brand="MySkolOS" autoHide>
      <div
        className="ms-app-session-bar"
        role="banner"
        aria-label={`${me.schoolName?.trim() || 'School'} workspace top bar`}
      >
        <BranchSwitcher schoolName={me.schoolName?.trim() || 'School'} />
        <div className="ms-school-topbar-actions">
          <NotificationBell />
          <LogoutButton appearance="icon" />
        </div>
      </div>
      <SessionIdleMonitor
        idleMinutes={sessionIdleMinutes}
        logoutPath="/auth/logout"
        signInPath="/welcome"
      />
      {children}
    </SchoolAppShell>
  );
}
