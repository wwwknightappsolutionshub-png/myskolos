import { cookies } from 'next/headers';

export type PlatformMe = {
  accountId: string;
  sessionId?: string;
  authLevel?: string;
  email: string | null;
  mfaEnabled?: boolean;
  status?: string;
};

export function platformSessionCookieName(): string {
  return process.env.PLATFORM_SESSION_COOKIE_NAME || 'platform_session';
}

export function platformApiBase(): string {
  return process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
}

/** Cookie header for server-side platform API calls. */
export async function platformCookieHeader(): Promise<string | null> {
  const jar = await cookies();
  const name = platformSessionCookieName();
  const token = jar.get(name)?.value;
  if (!token) return null;
  return `${name}=${token}`;
}

export async function fetchPlatformMe(): Promise<PlatformMe | null> {
  const cookie = await platformCookieHeader();
  if (!cookie) return null;
  const res = await fetch(`${platformApiBase()}/api/v1/platform/auth/me`, {
    headers: { cookie },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  return (await res.json()) as PlatformMe;
}

export function platformNeedsMfaEnrollment(me: PlatformMe): boolean {
  return me.status === 'enrollment_required' || me.authLevel === 'enrollment_required';
}
