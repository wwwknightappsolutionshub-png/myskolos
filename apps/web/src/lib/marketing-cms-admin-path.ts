/** Obscured marketing CMS admin URL (not `/admin`). Kept in sync with `routes.admin` in payload.config. */
export const MARKETING_CMS_ADMIN_PATH = '/wheretogo';

export function marketingCmsAdminPath(suffix = ''): string {
  if (!suffix) return MARKETING_CMS_ADMIN_PATH;
  return suffix.startsWith('/') ? `${MARKETING_CMS_ADMIN_PATH}${suffix}` : `${MARKETING_CMS_ADMIN_PATH}/${suffix}`;
}