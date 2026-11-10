const API_PREFIX = '/api/v1';

/** Browser-side helpers (same-origin via Next proxy). No next/headers. */
export async function browserCsrfToken(): Promise<string> {
  const res = await fetch(`${API_PREFIX}/auth/csrf`, { credentials: 'include', cache: 'no-store' });
  if (!res.ok) throw new Error('CSRF unavailable');
  const data = (await res.json()) as { csrfToken?: string };
  if (!data.csrfToken) throw new Error('CSRF unavailable');
  return data.csrfToken;
}

export async function browserApi(
  path: string,
  init: RequestInit & { csrf?: boolean } = {},
): Promise<Response> {
  const headersInit = new Headers(init.headers);
  if (
    init.csrf !== false &&
    init.method &&
    !['GET', 'HEAD', 'OPTIONS'].includes(init.method.toUpperCase())
  ) {
    const token = await browserCsrfToken();
    headersInit.set('x-csrf-token', token);
  }
  // Let the browser set multipart boundary for FormData; JSON otherwise.
  if (!headersInit.has('content-type') && init.body && !(init.body instanceof FormData)) {
    headersInit.set('content-type', 'application/json');
  }
  return fetch(`${API_PREFIX}${path}`, {
    ...init,
    headers: headersInit,
    credentials: 'include',
    cache: 'no-store',
  });
}
