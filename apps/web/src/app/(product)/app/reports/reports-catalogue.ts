export type ReportCard = {
  id: string;
  category: string;
  title: string;
  detail: string;
  href: string;
};

/** Cards the signed-in roles may open. Each href is an existing page. */
export function reportCardsFor(roles: string[]): ReportCard[] {
  const has = (role: string) => roles.includes(role);
  const learning = has('school_admin') || has('teacher');
  const finance = has('school_admin') || has('bursar') || has('accounts');
  const behaviour = has('school_admin') || has('teacher') || has('health_officer');
  const cards: ReportCard[] = [];
  if (learning) {
    cards.push(
      {
        id: 'recording',
        category: 'Academic',
        title: 'Recording completeness',
        detail: 'Counts of registers, scores, and report cards for the selected term.',
        href: '/app/reports/performance?section=recording',
      },
      {
        id: 'academic',
        category: 'Academic',
        title: 'Academic averages',
        detail: 'Class and subject averages from issued report cards only.',
        href: '/app/reports/performance?section=academic',
      },
      {
        id: 'report-cards',
        category: 'Academic',
        title: 'Report cards',
        detail: 'The existing report-card boards. Draft cards stay off the averages.',
        href: '/app/report-cards',
      },
      {
        id: 'results',
        category: 'Academic',
        title: 'Result snapshots',
        detail: 'Draft snapshots stay unpublished until the existing release step.',
        href: '/app/results',
      },
      {
        id: 'attendance',
        category: 'Attendance',
        title: 'Attendance report',
        detail: 'Term attendance from saved registers. The existing export stays on that report.',
        href: '/app/reports/performance?section=attendance',
      },
      {
        id: 'register',
        category: 'Attendance',
        title: 'Class register',
        detail: 'Open the attendance register for a class.',
        href: '/app/attendance',
      },
      {
        id: 'enrolment',
        category: 'Students',
        title: 'Enrolment counts',
        detail: 'Pupil counts by the school’s KG, Primary, JSS, and SSS levels.',
        href: '/app/reports/performance?section=enrolment',
      },
      {
        id: 'students',
        category: 'Students',
        title: 'Student directory',
        detail: 'The existing pupil list for this school.',
        href: '/app/students',
      },
    );
  }
  if (behaviour) {
    cards.push({
      id: 'behaviour',
      category: 'Behaviour',
      title: 'Behaviour incidents',
      detail: 'Incidents you are allowed to see. Narratives stay on that page.',
      href: '/app/behaviour',
    });
  }
  if (finance) {
    cards.push(
      {
        id: 'fees',
        category: 'Finance',
        title: 'Accounts and ledger',
        detail: 'The existing fees, invoices, and payments pages. No new money calculation.',
        href: '/app/fees',
      },
      {
        id: 'payments',
        category: 'Finance',
        title: 'Payments',
        detail: 'The existing payments list.',
        href: '/app/payments',
      },
      {
        id: 'payroll',
        category: 'Staff',
        title: 'Payroll',
        detail: 'Existing payroll runs. A bank export stays on the run that already has one.',
        href: '/app/payroll',
      },
    );
  }
  if (has('school_admin')) {
    cards.push({
      id: 'staff',
      category: 'Staff',
      title: 'Staff directory',
      detail: 'The existing staff list.',
      href: '/app/staff',
    });
  }
  if (has('school_admin') || has('librarian')) {
    cards.push({
      id: 'library',
      category: 'Library',
      title: 'Library',
      detail: 'The existing catalogue, loans, and overdue pages.',
      href: '/app/library',
    });
  }
  return cards;
}
