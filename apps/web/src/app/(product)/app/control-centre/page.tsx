import Link from 'next/link';
import { Alert, NavIcon, type NavIconName } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { CtrlPage } from './ctrl-kit';

export const dynamic = 'force-dynamic';

type ControlItem = {
  title: string;
  detail: string;
  icon: NavIconName;
  href?: string;
};

/** Column-major order matches the attached Settings directory (left column, then right). */
const CONTROL_ITEMS: ControlItem[] = [
  {
    title: 'School details',
    detail: 'Name, contact info, and logo shown across the app.',
    icon: 'setup',
    href: '/app/control-centre/school-details',
  },
  {
    title: 'Admission numbers',
    detail: 'Your format, and whether MySkolOS gives each new student the next number.',
    icon: 'students',
    href: '/app/control-centre/admission-numbers',
  },
  {
    title: 'Messaging',
    detail: 'Appoint the principal, head teacher and Inbox officers parents can write to.',
    icon: 'chat',
    href: '/app/control-centre/messaging',
  },
  {
    title: 'Data protection',
    detail: 'Confirm the data protection terms, and the letter that asks parents’ consent.',
    icon: 'privacy',
    href: '/app/control-centre/data-protection',
  },
  {
    title: 'Academics',
    detail: 'Years, terms, levels, arms, and subjects.',
    icon: 'academics',
    href: '/app/academics',
  },
  {
    title: 'Fee catalog',
    detail: 'Fee categories and items, with optional class/term scope.',
    icon: 'fees',
    href: '/app/fees?tab=catalog',
  },
  {
    title: 'Payments',
    detail: 'Connect your Paystack subaccount, or collect fees manually.',
    icon: 'fees',
    href: '/app/control-centre/payments',
  },
  {
    title: 'Attendance',
    detail: 'Subject-period attendance, and when a student counts as often absent.',
    icon: 'attendance',
    href: '/app/control-centre/attendance',
  },
  {
    title: 'Report cards',
    detail: 'Whether class position appears on printed cards and to families.',
    icon: 'reports',
    href: '/app/control-centre/report-cards',
  },
  {
    title: 'Weekly parent updates',
    detail: 'Monday notes to parents from attendance and scores. Off until you switch it on.',
    icon: 'megaphone',
    href: '/app/control-centre/weekly-updates',
  },
  {
    title: 'Plan',
    detail: 'Your plan and how many students it covers.',
    icon: 'layers',
    href: '/app/control-centre/plan',
  },
  {
    title: 'Security',
    detail: 'Two-factor authentication for your owner account.',
    icon: 'shield',
    href: '/app/control-centre/security',
  },
  {
    title: 'School website',
    detail: 'Draft, preview and publish this school’s public pages. Not the MySkolOS marketing site.',
    icon: 'portal',
    href: '/app/control-centre/website',
  },
  {
    title: 'Admissions',
    detail: 'Your online application form, the classes open, and who hears about each new application.',
    icon: 'admissions',
    href: '/app/control-centre/admissions',
  },
  {
    title: 'Users',
    detail: 'Staff accounts, roles, and invitations.',
    icon: 'grants',
    href: '/app/control-centre/users',
  },
  {
    title: 'Account deletion requests',
    detail: 'People who asked, from the app, for their account to be deleted.',
    icon: 'account',
    href: '/app/control-centre/deletion-requests',
  },
  {
    title: 'Grading',
    detail: 'Component weights and grade boundaries.',
    icon: 'assessments',
    href: '/app/academics?tab=grading',
  },
  {
    title: 'Discounts',
    detail: 'Per-student discount rules applied to invoiced fees.',
    icon: 'fees',
    href: '/app/fees?tab=discounts',
  },
  {
    title: 'Bell schedule',
    detail: 'The periods of the school day and the days your school meets.',
    icon: 'ops',
    href: '/app/timesheet',
  },
  {
    title: 'Behaviour',
    detail: 'Behaviour points, and the categories teachers choose from.',
    icon: 'health',
    href: '/app/control-centre/behaviour',
  },
  {
    title: 'Notifications',
    detail: 'Email and SMS channels for guardian invitations and reminders.',
    icon: 'bell',
    href: '/app/control-centre/notifications',
  },
  {
    title: 'AI marking drafts',
    detail: 'Let teachers ask AI for a first draft of marks and feedback. Off until you switch it on.',
    icon: 'assessments',
    href: '/app/control-centre/ai-marking',
  },
  {
    title: 'AI usage',
    detail: 'What the AI features have used this month, and what’s left.',
    icon: 'overview',
    href: '/app/control-centre/ai-usage',
  },
  {
    title: 'My profile',
    detail: 'Bank Verification Number and payroll details.',
    icon: 'staff',
    href: '/app/control-centre/profile',
  },
];

export default async function ControlCentrePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return <Alert tone="error">school_admin is required to open Control Centre.</Alert>;
  }

  return (
    <CtrlPage home title="Control Centre" detail="Manage your school’s configuration.">
      <div className="ms-ctrl-grid">
        {CONTROL_ITEMS.map((item) => {
          const inner = (
            <>
              <span className="ms-ctrl-icon" aria-hidden="true">
                <NavIcon name={item.icon} />
              </span>
              <span className="ms-ctrl-copy">
                <strong>{item.title}</strong>
                <em>{item.detail}</em>
              </span>
            </>
          );
          if (item.href) {
            return (
              <Link key={item.title} href={item.href} className="ms-ctrl-card">
                {inner}
              </Link>
            );
          }
          return (
            <div key={item.title} className="ms-ctrl-card is-off" aria-disabled="true">
              {inner}
            </div>
          );
        })}
      </div>
    </CtrlPage>
  );
}
