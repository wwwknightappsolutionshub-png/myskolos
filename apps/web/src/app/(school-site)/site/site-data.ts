import { serverApiFetch } from '@/lib/server-api';
import type { PublicSite, PublicSitePage } from './site-view';

export async function loadPublicSite(): Promise<
  { ok: true; website: PublicSite } | { ok: false; error: string; status: number }
> {
  const res = await serverApiFetch('/api/v1/public/website');
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error:
        res.status === 403
          ? 'This address is not a known school website.'
          : `Unable to load this school website (${res.status}).`,
    };
  }
  return { ok: true, website: (await res.json()) as PublicSite };
}

export async function loadPublicSitePage(
  slug: string,
): Promise<{ ok: true; website: PublicSitePage } | { ok: false; error: string; status: number }> {
  const res = await serverApiFetch(`/api/v1/public/website/pages/${encodeURIComponent(slug)}`);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: res.status === 403 || res.status === 404 ? 'Page not found.' : `Unable to load page (${res.status}).`,
    };
  }
  return { ok: true, website: (await res.json()) as PublicSitePage };
}
