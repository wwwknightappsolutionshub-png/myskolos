/** User-visible role names (not database role ids). */
export const ROLE_LABEL_SCHOOL_LEAD = 'School lead';
export const ROLE_LABEL_SCHOOL_LEADS = 'School leads';

export const ROLE_DISPLAY: Record<string, string> = {
  school_admin: ROLE_LABEL_SCHOOL_LEAD,
};

export function roleDisplayLabel(roleId: string, fallback?: string): string {
  return ROLE_DISPLAY[roleId] ?? fallback ?? roleId.replace(/_/g, ' ');
}