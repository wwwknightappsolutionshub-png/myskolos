'use client';

import { useEffect } from 'react';
import { MARKETING_CMS_ADMIN_PATH } from '@/lib/marketing-cms-admin-path';

/**
 * Registers the public-asset service worker. Skips platform/admin, automated
 * browsers, and insecure non-localhost pages. Does not store sessions.
 */
export function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;
    const path = window.location.pathname;
    if (path.startsWith('/platform') || path.startsWith(MARKETING_CMS_ADMIN_PATH)) return;
    const automated =
      'webdriver' in navigator && (navigator as Navigator & { webdriver?: boolean }).webdriver;
    if (automated) return;
    if (!window.isSecureContext) return;
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      /* Loopback installability is not claimed; ignore register failure. */
    });
  }, []);

  return null;
}
