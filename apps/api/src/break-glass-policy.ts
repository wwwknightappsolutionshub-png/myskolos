/** Platform MFA break-glass must never be silent in production. */
export function isPlatformMfaBreakGlassAllowed(env: {
  NODE_ENV: string;
  ALLOW_PLATFORM_MFA_BREAK_GLASS?: string | undefined;
}): boolean {
  return env.NODE_ENV !== 'production' || env.ALLOW_PLATFORM_MFA_BREAK_GLASS === '1';
}
