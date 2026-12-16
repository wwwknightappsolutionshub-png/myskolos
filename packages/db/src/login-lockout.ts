/** Temporary sign-in suspension after repeated password failures (owner policy). */
export const LOGIN_LOCKOUT_HOURS = 12;

export function loginLockoutActive(lockedAt: Date | null | undefined, nowMs = Date.now()): boolean {
  if (!lockedAt) return false;
  const until = lockedAt.getTime() + LOGIN_LOCKOUT_HOURS * 3_600_000;
  return nowMs < until;
}

export function loginLockoutExpired(lockedAt: Date | null | undefined, nowMs = Date.now()): boolean {
  if (!lockedAt) return false;
  const until = lockedAt.getTime() + LOGIN_LOCKOUT_HOURS * 3_600_000;
  return nowMs >= until;
}