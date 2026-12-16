/** School sign-in is host-bound (OD-02). Bare loopback cannot pick a tenant. */

export const LAB_SCHOOL_A_LOGIN = 'http://accept-a.lab.localhost:3000/welcome';
export const LAB_SCHOOL_B_LOGIN = 'http://accept-b.lab.localhost:3000/welcome';

export function hostnameFromHostHeader(hostHeader: string | null | undefined): string {
  return (hostHeader ?? '').trim().toLowerCase().split(':')[0] ?? '';
}

export function isBareLoopbackHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '[::1]' || h === '::1';
}

export function schoolLoginErrorMessage(
  code?: string,
  onBareHost?: boolean,
  schoolHost?: string,
): string {
  if (code === 'TENANT_UNKNOWN' || code === 'HOST_UNTRUSTED' || onBareHost) {
    return (
      'This page is not tied to a school host. Open the school’s own sign-in URL ' +
      '(for local lab: accept-a.lab.localhost:3000/welcome). Platform operators use /engine/welcome.'
    );
  }
  if (code === 'AUTH_LOGIN_LOCKED' || code === 'AUTH_RATE_LIMITED') {
    return 'This email is locked after too many failed sign-in attempts. Reset your password to regain access.';
  }
  if (code === 'CSRF_INVALID' || code === 'CSRF') {
    return 'Sign-in could not start (security token). Refresh this page and try again.';
  }
  if (code === 'NETWORK') {
    return 'Could not reach the sign-in service. Confirm the API is running, then refresh.';
  }
  if (schoolHost?.endsWith('.lab.localhost')) {
    return (
      'Unable to sign in. Email or password does not match an account on this school host. ' +
      'The same email on School B has a different password. Use the `password` field from ' +
      '%LOCALAPPDATA%\\MySkolOS\\local-acceptance\\credentials.json — not totpSecret, and not a saved old password. ' +
      'Three failed tries in five minutes lock the email until password reset.'
    );
  }
  return 'Unable to sign in. Check your email and password.';
}
