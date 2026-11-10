import type { NavIconName } from '@myskolos/ui';

const RULES: Array<{ test: RegExp; icon: NavIconName }> = [
  { test: /\/setup/, icon: 'setup' },
  { test: /\/admissions/, icon: 'admissions' },
  { test: /\/guardians/, icon: 'portal' },
  { test: /\/students/, icon: 'students' },
  { test: /\/form-class/, icon: 'students' },
  { test: /\/portal\/children/, icon: 'students' },
  { test: /\/portal\/staff/, icon: 'portal' },
  { test: /\/users/, icon: 'staff' },
  { test: /\/staff|\/hr-leave/, icon: 'staff' },
  { test: /\/behaviour/, icon: 'behaviour' },
  { test: /\/attendance/, icon: 'attendance' },
  { test: /\/assignments|\/homework/, icon: 'assignments' },
  { test: /\/assessments|\/cbt/, icon: 'assessments' },
  { test: /\/results|\/report-cards|\/result-checker/, icon: 'results' },
  { test: /\/fees|\/payments|\/ledger/, icon: 'fees' },
  { test: /\/payroll/, icon: 'payroll' },
  { test: /\/messages/, icon: 'chat' },
  { test: /\/announcements/, icon: 'megaphone' },
  { test: /\/notifications/, icon: 'bell' },
  { test: /\/account/, icon: 'shield' },
  { test: /\/documents/, icon: 'documents' },
  { test: /\/library/, icon: 'catalogue' },
  { test: /\/family\/timetable|\/family\/calendar|\/family\/learning/, icon: 'academics' },
  { test: /\/family\/attendance/, icon: 'attendance' },
  { test: /\/family\/pickup/, icon: 'students' },
  { test: /\/family\/homework/, icon: 'assignments' },
  { test: /\/family\/leave/, icon: 'leaveout' },
  { test: /\/family\/results/, icon: 'results' },
  { test: /\/family\/uniform/, icon: 'catalogue' },
  { test: /\/family\/transport/, icon: 'vehicle' },
  { test: /\/family\/library/, icon: 'loans' },
  { test: /\/family\/bills/, icon: 'fees' },
  { test: /\/family\/documents/, icon: 'documents' },
  { test: /\/portal/, icon: 'home' },
];

export function iconForHref(href: string): NavIconName {
  const path = href.split('?')[0] ?? href;
  const hit = RULES.find((rule) => rule.test.test(path));
  return hit?.icon ?? 'layers';
}
