import { browserApi } from '@/lib/browser-api';

export async function ccGet<T>(path: string): Promise<T> {
  const res = await browserApi(`/platform/cc${path}`, { method: 'GET', csrf: false });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
    throw new Error(body?.message || body?.code || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function ccPost<T>(path: string, body: unknown, expected = 200): Promise<T> {
  const res = await browserApi(`/platform/cc${path}`, {
    method: 'POST',
    csrf: true,
    body: JSON.stringify(body),
  });
  if (res.status !== expected && !(expected === 200 && res.ok)) {
    const data = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
    throw new Error(data?.message || data?.code || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}
