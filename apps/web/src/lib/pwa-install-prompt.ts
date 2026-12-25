/** Surfaces and gates for the delayed PWA install dialog. Never blocks sign-in. */

import type { PwaAudience } from './pwa-manifest';
import { MARKETING_CMS_ADMIN_PATH } from './marketing-cms-admin-path';

export const PWA_INSTALL_DELAY_MS = 3000;
export const PWA_INSTALL_DISMISS_KEY = 'myskolos.pwa-install.dismissed';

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

export function pwaInstallDialogBody(audience: PwaAudience): string {
  if (audience === 'marketing') {
    return 'Add MySkolOS to your home screen for quicker return visits. This shortcut opens our public site — use your school sign-in link for that school’s workspace.';
  }
  return 'Add our school app on your phone for quicker return visits. School records stay on the school’s space securely.';
}
