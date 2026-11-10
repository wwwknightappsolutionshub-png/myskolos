import { isLoopbackUrl } from './csrf.js';

/**
 * Session/CSRF cookie Secure flag.
 * Production always requires Secure. Non-production uses Secure for non-loopback
 * APP_PUBLIC_URL hosts. Local HTTP loopback may omit Secure for Playwright/dev.
 * OD-07 production host/TLS topology remains OPEN — this does not claim deployment TLS.
 */
export function cookieSecureForEnv(input: { nodeEnv: string; appPublicUrl: string }): boolean {
  if (input.nodeEnv === 'production') return true;
  return !isLoopbackUrl(input.appPublicUrl);
}
