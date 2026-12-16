/**
 * WP-19B phased browser E2E (one harness session: single provision, API+web, cleanup).
 * Every spec file appears exactly once; same Playwright config and security posture as a full run.
 */
export const BROWSER_E2E_PHASES = [
  {
    id: '1',
    label: 'Public marketing, transport gates, PWA, multi-host auth',
    files: [
      'e2e/marketing.spec.ts',
      'e2e/multi-host-auth.spec.ts',
      'e2e/step17-public-content.spec.ts',
      'e2e/transport.spec.ts',
      'e2e/school-pwa.spec.ts',
    ],
  },
  {
    id: '2',
    label: 'School academics, admissions, attendance, assignments, assessments, profiles, IDs',
    files: [
      'e2e/academics.spec.ts',
      'e2e/admissions.spec.ts',
      'e2e/attendance.spec.ts',
      'e2e/assignments.spec.ts',
      'e2e/assessments.spec.ts',
      'e2e/student-profile.spec.ts',
      'e2e/pupils-id.spec.ts',
      'e2e/staff-id.spec.ts',
      'e2e/staff-payroll.spec.ts',
    ],
  },
  {
    id: '3',
    label: 'Fees, ledger, results, reports, payment setup, documents & imports',
    files: [
      'e2e/fees.spec.ts',
      'e2e/ledger-discounts.spec.ts',
      'e2e/ledger-expenses.spec.ts',
      'e2e/ledger-record-payment.spec.ts',
      'e2e/results.spec.ts',
      'e2e/reports.spec.ts',
      'e2e/payment-setup.spec.ts',
      'e2e/documents-imports.spec.ts',
    ],
  },
  {
    id: '4',
    label: 'Announcements & portals, responsive school shell',
    files: ['e2e/announcements-portals.spec.ts', 'e2e/school-shell-mobile.spec.ts'],
  },
  {
    id: '5',
    label: 'Platform Control Centre (integrations, infrastructure, break-glass)',
    files: [
      'e2e/platform-integrations.spec.ts',
      'e2e/platform-infrastructure.spec.ts',
      'e2e/platform-break-glass-retrospective.spec.ts',
    ],
  },
  {
    id: '6',
    label: 'Accessibility (axe + keyboard matrix)',
    files: ['e2e/accessibility.spec.ts'],
  },
];

const expectedFiles = new Set(
  BROWSER_E2E_PHASES.flatMap((p) => p.files).map((f) => f.replace(/\\/g, '/')),
);
if (expectedFiles.size !== BROWSER_E2E_PHASES.flatMap((p) => p.files).length) {
  throw new Error('browser-e2e-phases: duplicate spec file in phase list');
}