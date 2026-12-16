import { isBareLoopbackHost } from './school-login-host';
import { PWA_THEME_COLOR } from './pwa-cache-policy';

export type PwaAudience = 'school' | 'marketing';

export type PwaManifest = {
  id: string;
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  scope: string;
  display: 'standalone';
  background_color: string;
  theme_color: string;
  lang: string;
  dir: 'ltr';
  icons: Array<{
    src: string;
    sizes: string;
    type: string;
    purpose: string;
  }>;
};

/** School PWA vs public marketing PWA. Apex myskolos.com stays marketing (OD-07 Option A). */
export function pwaAudienceForHostname(hostname: string): PwaAudience {
  const host = hostname.trim().toLowerCase();
  if (!host || isBareLoopbackHost(host)) return 'marketing';
  if (host === 'myskolos.com' || host === 'www.myskolos.com') return 'marketing';
  return 'school';
}

export function buildPwaManifest(origin: string): PwaManifest {
  const parsed = new URL(origin);
  const hostname = parsed.hostname;
  const audience = pwaAudienceForHostname(hostname);
  const base = parsed.origin;
  const schoolLabel = hostname.split('.')[0] || 'school';
  const startPath = audience === 'school' ? '/welcome' : '/';
  const startUrl = `${base}${startPath}`;
  return {
    id: `${base}/`,
    name: audience === 'school' ? `MySkolOS · ${schoolLabel}` : 'MySkolOS',
    short_name: audience === 'school' ? schoolLabel.slice(0, 12) : 'MySkolOS',
    description:
      audience === 'school'
        ? 'School workspace on this host only. Records stay on this school’s space.'
        : 'MySkolOS public site. Not a school workspace.',
    start_url: startUrl,
    scope: `${base}/`,
    display: 'standalone',
    background_color: PWA_THEME_COLOR,
    theme_color: PWA_THEME_COLOR,
    lang: 'en',
    dir: 'ltr',
    icons: [
      {
        src: `${base}/pwa/icon-192.png`,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: `${base}/pwa/icon-512.png`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: `${base}/pwa/icon-192.png`,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: `${base}/pwa/icon-512.png`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
