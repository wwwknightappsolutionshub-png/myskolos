export type SettingsCard = {
  title: string;
  detail: string;
  href: string;
};

export type SettingsSection = {
  id: string;
  title: string;
  note?: string;
  cards: SettingsCard[];
};

/** Existing school settings only. No restore, backup, or new provider. */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    id: 'profile',
    title: 'School profile',
    cards: [
      {
        title: 'School details',
        detail: 'Name, contact info, and logo already saved for this school.',
        href: '/app/control-centre/school-details',
      },
      {
        title: 'School setup',
        detail: 'The existing onboarding steps for profile, campuses, and the academic year.',
        href: '/app/setup',
      },
      {
        title: 'School website',
        detail: 'Draft and publish this school’s public pages.',
        href: '/app/control-centre/website',
      },
      {
        title: 'Plan',
        detail: 'The plan already recorded for this school, and how many students it covers.',
        href: '/app/control-centre/plan',
      },
      {
        title: 'My profile',
        detail: 'Photo and payroll details for your own account. A Bank Verification Number is not collected.',
        href: '/app/control-centre/profile',
      },
    ],
  },
  {
    id: 'academic',
    title: 'Academic configuration',
    cards: [
      {
        title: 'Academics',
        detail: 'Years, terms, KG–SSS levels, arms, and subjects.',
        href: '/app/academics',
      },
      {
        title: 'Grading',
        detail: 'The component weights and grade boundaries already stored for this school.',
        href: '/app/academics?tab=grading',
      },
      {
        title: 'Bell schedule',
        detail: 'The periods of the school day and the days the school meets.',
        href: '/app/timesheet',
      },
      {
        title: 'Report cards',
        detail: 'Whether class position appears on printed cards and to families.',
        href: '/app/control-centre/report-cards',
      },
      {
        title: 'Admission numbers',
        detail: 'The number format, and whether the next number is assigned automatically.',
        href: '/app/control-centre/admission-numbers',
      },
      {
        title: 'Admissions',
        detail: 'The online application form and who is told about a new application.',
        href: '/app/control-centre/admissions',
      },
    ],
  },
  {
    id: 'attendance',
    title: 'Attendance configuration',
    cards: [
      {
        title: 'Attendance',
        detail: 'Subject-period attendance, and when a student counts as often absent. Present, late, absent, and excused stay as they are.',
        href: '/app/control-centre/attendance',
      },
    ],
  },
  {
    id: 'communication',
    title: 'Communication and notifications',
    cards: [
      {
        title: 'Notifications and quiet hours',
        detail: 'The existing channel switches and the school quiet-hours clock. Sending stays off until a channel is actually configured.',
        href: '/app/control-centre/notifications',
      },
      {
        title: 'Messaging',
        detail: 'Who parents can write to: principal, head teacher, and inbox officers.',
        href: '/app/control-centre/messaging',
      },
      {
        title: 'Weekly parent updates',
        detail: 'Monday notes. Off until this school switches them on.',
        href: '/app/control-centre/weekly-updates',
      },
    ],
  },
  {
    id: 'finance',
    title: 'Finance configuration',
    cards: [
      {
        title: 'Fee catalog',
        detail: 'Fee categories and items already used by the ledger.',
        href: '/app/fees?tab=catalog',
      },
      {
        title: 'Discounts',
        detail: 'Per-student discount rules applied to invoiced fees.',
        href: '/app/fees?tab=discounts',
      },
      {
        title: 'Payments',
        detail: 'Paystack stays Not configured until this school’s existing payment setup is connected. Manual payments stay available.',
        href: '/app/control-centre/payments',
      },
      {
        title: 'Fee recording access',
        detail: 'Which roles may record manual fee payments. Only bursar may create invoices.',
        href: '/app/control-centre/fee-access',
      },
    ],
  },
  {
    id: 'security',
    title: 'Security and access',
    note: 'Database restore and platform backup stay with the platform operator. They are not on this page.',
    cards: [
      {
        title: 'Security and audit',
        detail: 'Authenticator status and the school audit log. The IP address stays visible only to a school administrator.',
        href: '/app/control-centre/security',
      },
      {
        title: 'Users',
        detail: 'Staff accounts, roles, and invitations. A person cannot grant themselves a higher role from here.',
        href: '/app/control-centre/users',
      },
      {
        title: 'Data protection',
        detail: 'The data protection terms and the letter that asks parents for consent.',
        href: '/app/control-centre/data-protection',
      },
      {
        title: 'Account deletion requests',
        detail: 'People who asked, from the app, for their account to be deleted.',
        href: '/app/control-centre/deletion-requests',
      },
    ],
  },
  {
    id: 'other',
    title: 'Other school settings',
    cards: [
      {
        title: 'Behaviour points',
        detail: 'The existing points switch. Incident records stay on the behaviour page.',
        href: '/app/control-centre/behaviour',
      },
      {
        title: 'AI marking drafts',
        detail: 'Unavailable. The switch stays off. Marks are not sent to a generator.',
        href: '/app/control-centre/ai-marking',
      },
      {
        title: 'AI usage',
        detail: 'Unavailable. No pupil data is sent to an AI service from this school.',
        href: '/app/control-centre/ai-usage',
      },
    ],
  },
];

/** A channel is "connected" only when the existing status says the provider is active. */
export function channelHeadline(statusLabel: string): 'Connected and active' | 'Not configured' {
  return statusLabel === 'Connected and active' ? 'Connected and active' : 'Not configured';
}

/**
 * A submitted school bank request is not a live Paystack connection.
 * The gateway stays Not configured until a platform secret is saved.
 */
export function paystackHeadline(connected: boolean): 'Connected and active' | 'Not configured' {
  return connected ? 'Connected and active' : 'Not configured';
}

export function backupHeadline(headline: 'Connected' | 'Not connected'): 'Connected and active' | 'Not configured' {
  return headline === 'Connected' ? 'Connected and active' : 'Not configured';
}
