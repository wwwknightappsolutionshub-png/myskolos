/** Approved home hero v6 copy — seed, CMS normalisation, and marketing seed. */
export const APPROVED_HERO_V6 = {
  eyebrow: 'Before spreadsheets · after one record',
  lineOne: 'Stop reconciling versions.',
  lineTwo: 'Unify your school system.',
  brandInLineTwo: false,
  support:
    'School administration software that keeps admissions, classwork, bursar billing, and parent portal updates on one student record — so staff stop chasing the same answer in three places.',
  primaryCtaLabel: 'Request early access',
  primaryCtaHref: '#join',
  secondaryCtaLabel: 'Tour the platform →',
  secondaryCtaHref: '#platform',
  micro: 'Request access. No card required to get started.',
} as const;

export const MYSKOLOS_TAGLINE = 'One School. One Record Unified';

/** Detect pre–v6 CMS rows still published on demo VPS. */
export function isLegacyHeroHeading(lineOne: unknown, lineTwo?: unknown): boolean {
  const a = String(lineOne ?? '');
  const b = String(lineTwo ?? '');
  if (/fees,\s*results,\s*families/i.test(a)) return true;
  if (/one school record/i.test(b) && !/unify your school system/i.test(b)) return true;
  return false;
}