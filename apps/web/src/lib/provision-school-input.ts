/**
 * Provision request checks for Next server actions (avoid @myskolos/contracts in webpack bundles).
 * Must stay aligned with ProvisionSchoolRequestSchema in packages/contracts.
 */

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isProvisionSchoolPayloadValid(
  displayName: string,
  slug: string,
  primaryHost: string,
): boolean {
  if (displayName.length < 2 || displayName.length > 200) return false;
  if (!slug || !SLUG_RE.test(slug) || slug.length > 64) return false;
  if (primaryHost.length < 3 || primaryHost.length > 253) return false;
  return true;
}