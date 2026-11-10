import { headers } from 'next/headers';

const API_PREFIX = '/api/v1';

function apiBase(): string {
  return process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
}

export type MeResponse = {
  tenantId: string;
  accountId: string;
  sessionId: string;
  email: string;
  displayName: string;
  /** School profile / tenant display name for workspace chrome. */
  schoolName?: string;
  roles: string[];
  mfaEnabled?: boolean;
  authLevel?: 'full' | 'enrollment_required';
  status?: string;
};

export function schoolWorkspaceKicker(schoolName?: string | null): string {
  const name = schoolName?.trim() || 'School';
  return `${name} workspace`;
}

async function forwardedHostHeader(): Promise<HeadersInit> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  if (!host) return {};
  return { 'x-forwarded-host': host.split(',')[0]!.trim() };
}

/** Server-side authenticated fetch to Nest (forwards cookies + host). */
export async function serverApiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const h = await headers();
  const cookie = h.get('cookie') ?? '';
  const fwd = await forwardedHostHeader();
  const url = `${apiBase()}${path.startsWith('/api/') ? path : `${API_PREFIX}${path}`}`;
  return fetch(url, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      ...fwd,
      cookie,
    },
    cache: 'no-store',
  });
}

export async function fetchMeServer(): Promise<MeResponse | null> {
  const res = await serverApiFetch('/api/v1/auth/me');
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) return null;
  return (await res.json()) as MeResponse;
}
