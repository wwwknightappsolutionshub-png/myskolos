/** Retired public auth URLs — rewritten to the branded removal page (URL bar unchanged). */
export const LEGACY_AUTH_PATH_EXACT = new Set([
  '/login',
  '/sign-in',
  '/platform/login',
  '/platform/sign-in',
]);

export function isLegacyAuthPath(pathname: string): boolean {
  if (LEGACY_AUTH_PATH_EXACT.has(pathname)) return true;
  const legacyRoots = ['/login/', '/sign-in/', '/platform/login/', '/platform/sign-in/'];
  return legacyRoots.some((root) => pathname.startsWith(root));
}