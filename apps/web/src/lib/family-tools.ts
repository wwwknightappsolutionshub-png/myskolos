import type { NavIconName } from '@myskolos/ui';

export const FAMILY_TOOL_SLUGS = [
  'timetable',
  'attendance',
  'calendar',
  'pickup',
  'homework',
  'leave',
  'results',
  'uniform',
  'transport',
  'library',
  'learning',
  'bills',
  'documents',
] as const;

export type FamilyToolSlug = (typeof FAMILY_TOOL_SLUGS)[number];

export type FamilyPanelId =
  | 'timetable'
  | 'attendance'
  | 'contact'
  | 'bills'
  | 'calendar'
  | 'documents'
  | 'results'
  | 'uniform'
  | 'pickup'
  | 'leave'
  | 'transport'
  | 'library'
  | 'homework'
  | 'learning';

export type FamilyToolPage = {
  slug: FamilyToolSlug;
  label: string;
  detail: string;
  purpose: string;
  icon: NavIconName;
  panels: FamilyPanelId[];
};

export const FAMILY_TOOL_PAGES: FamilyToolPage[] = [
  {
    slug: 'timetable',
    label: 'Timetable',
    detail: 'Published class week',
    purpose: 'Published class timetable for the current term. Draft weeks stay hidden.',
    icon: 'academics',
    panels: ['timetable', 'calendar'],
  },
  {
    slug: 'attendance',
    label: 'Attendance',
    detail: 'Absence and lateness',
    purpose: 'Register pattern for this linked child, plus who to contact at school.',
    icon: 'attendance',
    panels: ['attendance', 'contact'],
  },
  {
    slug: 'calendar',
    label: 'Calendar',
    detail: 'Term dates',
    purpose: 'Published term dates, school events and visible public holidays.',
    icon: 'academics',
    panels: ['calendar', 'timetable'],
  },
  {
    slug: 'pickup',
    label: 'Pickup',
    detail: 'Authorised collectors',
    purpose: 'People allowed to collect this child. Custody flags beyond the link are not modelled here.',
    icon: 'students',
    panels: ['pickup', 'leave'],
  },
  {
    slug: 'homework',
    label: 'Homework',
    detail: 'Class board',
    purpose: 'Published homework for this child’s class. Mark submitted for this child only.',
    icon: 'assignments',
    panels: ['homework', 'learning'],
  },
  {
    slug: 'leave',
    label: 'Leave / exeats',
    detail: 'Boarders only',
    purpose: 'Leave-out requests for a hostel boarder. Day students cannot request leave here.',
    icon: 'layers',
    panels: ['leave', 'pickup'],
  },
  {
    slug: 'results',
    label: 'Results',
    detail: 'School-issued PIN',
    purpose: 'Published reports and the school-issued PIN checker for this child only.',
    icon: 'results',
    panels: ['results'],
  },
  {
    slug: 'uniform',
    label: 'Uniform & books',
    detail: 'View-only price pack',
    purpose: 'Published store prices grouped as uniforms, books and other. You cannot order here.',
    icon: 'fees',
    panels: ['uniform', 'bills'],
  },
  {
    slug: 'transport',
    label: 'Transport',
    detail: 'Route, no live GPS',
    purpose: 'Assigned bus route and today’s scans. Live GPS is not used.',
    icon: 'ops',
    panels: ['transport'],
  },
  {
    slug: 'library',
    label: 'Library',
    detail: 'Open loans',
    purpose: 'Loans for this child. Fine amounts are staff-adjusted, not family-edited.',
    icon: 'documents',
    panels: ['library'],
  },
  {
    slug: 'learning',
    label: 'Learning pack',
    detail: 'Approved outlines',
    purpose: 'Approved teaching outlines for the class. Answer keys are not included.',
    icon: 'academics',
    panels: ['learning', 'homework'],
  },
  {
    slug: 'bills',
    label: 'Bills',
    detail: 'Invoices and receipts',
    purpose: 'Issued invoices and posted receipts. There is no online payment here.',
    icon: 'fees',
    panels: ['bills', 'uniform'],
  },
  {
    slug: 'documents',
    label: 'Documents',
    detail: 'Files for home',
    purpose: 'Only files the school marked for families, accepted and scan-clean.',
    icon: 'documents',
    panels: ['documents'],
  },
];

export function relatedFamilyToolPages(slug: string): FamilyToolPage[] {
  const page = familyToolPage(slug);
  if (!page) return [];
  const extras = page.panels.filter((panel) => panel !== page.slug);
  return FAMILY_TOOL_PAGES.filter((row) => extras.includes(row.slug as FamilyPanelId));
}

export function familyToolPage(slug: string): FamilyToolPage | null {
  return FAMILY_TOOL_PAGES.find((row) => row.slug === slug) ?? null;
}
