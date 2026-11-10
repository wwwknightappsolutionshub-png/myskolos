import {
  PWA_CACHE_NAME,
  PWA_NEVER_CACHE_PREFIXES,
  PWA_OFFLINE_PATH,
  PWA_STATIC_CACHE_PREFIXES,
} from './pwa-cache-policy';

/** Service worker source served at /sw.js — keep in lockstep with pwa-cache-policy. */
export function serviceWorkerScript(): string {
  return `/* MySkolOS Slice 3 — public static assets only. Never cache school records. */
const CACHE = ${JSON.stringify(PWA_CACHE_NAME)};
const NEVER = ${JSON.stringify(PWA_NEVER_CACHE_PREFIXES)};
const STATIC_OK = ${JSON.stringify(PWA_STATIC_CACHE_PREFIXES)};
const OFFLINE = ${JSON.stringify(PWA_OFFLINE_PATH)};

function matchesPrefix(pathname, prefix) {
  if (prefix.endsWith('/')) return pathname === prefix.slice(0, -1) || pathname.startsWith(prefix);
  return pathname === prefix || pathname.startsWith(prefix + '/');
}

function neverCache(pathname) {
  return NEVER.some((prefix) => matchesPrefix(pathname, prefix));
}

function mayStatic(pathname) {
  if (pathname === OFFLINE) return true;
  return STATIC_OK.some((prefix) => matchesPrefix(pathname, prefix));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([OFFLINE, '/pwa/icon-192.png', '/pwa/icon-512.png', '/pwa/favicon-32.png']);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  if (neverCache(url.pathname)) return;

  const isNavigate = req.mode === 'navigate';
  if (isNavigate) {
    event.respondWith((async () => {
      try {
        return await fetch(req);
      } catch {
        const cache = await caches.open(CACHE);
        const offline = await cache.match(OFFLINE);
        return offline || new Response('You are offline. School records are not stored on this device.', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
    })());
    return;
  }

  if (!mayStatic(url.pathname)) return;

  event.respondWith((async () => {
    try {
      const fresh = await fetch(req);
      if (fresh.ok && !fresh.headers.has('set-cookie')) {
        const cache = await caches.open(CACHE);
        cache.put(req, fresh.clone());
      }
      return fresh;
    } catch {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      throw new Error('offline');
    }
  })());
});

self.addEventListener('push', (event) => {
  let title = 'School notice';
  let href = '/app/notifications';
  try {
    const data = event.data ? event.data.json() : {};
    if (data && typeof data.title === 'string' && data.title.length <= 80 && !data.body) {
      title = data.title;
    }
    if (data && typeof data.href === 'string' && data.href.indexOf('/app/') === 0) {
      href = data.href;
    }
  } catch (_) {}
  event.waitUntil(self.registration.showNotification(title, {
    body: '',
    data: { href: href },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const href = (event.notification.data && event.notification.data.href) || '/app/notifications';
  event.waitUntil(self.clients.openWindow(href));
});
`;
}
