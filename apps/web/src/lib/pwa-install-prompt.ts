/** Surfaces and gates for the delayed PWA install dialog. Never blocks sign-in. */

export const PWA_INSTALL_DELAY_MS = 3000;
export const PWA_INSTALL_DISMISS_KEY = 'myskolos.pwa-install.dismissed';

import { MARKETING_CMS_ADMIN_PATH } from './marketing-cms-admin-path';

export function pwaInstallPromptSurface(pathname: string): boolean {
  const path = (pathname.split('?')[0] || '/').replace(/\/+$/, '') || '/';
  if (path.startsWith('/platform') || path.startsWith(MARKETING_CMS_ADMIN_PATH)) return false;
  return path === '/' || path === '/welcome' || path === '/app';
}

export function pwaIsStandaloneDisplay(input: {
  displayModeStandalone?: boolean;
  iosStandalone?: boolean;
}): boolean {
  return Boolean(input.displayModeStandalone || input.iosStandalone);
}

export function pwaShouldAutoPrompt(input: {
  pathname: string;
  dismissedThisSession: boolean;
  standalone: boolean;
  automatedBrowser: boolean;
  secureContext: boolean;
}): boolean {
  if (input.automatedBrowser) return false;
  if (!input.secureContext) return false;
  if (input.standalone) return false;
  if (input.dismissedThisSession) return false;
  return pwaInstallPromptSurface(input.pathname);
}

export function pwaLooksLikeIos(userAgent: string, maxTouchPoints: number): boolean {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return true;
  return ua.includes('macintosh') && maxTouchPoints > 1;
}
