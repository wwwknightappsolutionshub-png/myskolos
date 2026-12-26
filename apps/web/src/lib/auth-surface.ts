/**
 * Public school welcome (credential) paths — not API.
 * Legacy `/login`, `/sign-in`, and `/platform/sign-in` are retired (branded 404).
 */
export const SCHOOL_WELCOME_PATH = '/welcome';
export const SCHOOL_WELCOME_RESET_PATH = '/welcome/reset';
export const SCHOOL_WELCOME_MAGIC_PATH = '/welcome/magic';
export const SCHOOL_WELCOME_ACTIVATE_PATH = '/welcome/activate';
export const PLATFORM_WELCOME_PATH = '/engine/welcome';
export const PLATFORM_WELCOME_RESET_PATH = '/engine/welcome/reset';

/** @deprecated use SCHOOL_WELCOME_PATH */
export const SCHOOL_SIGN_IN_PATH = SCHOOL_WELCOME_PATH;
export const SCHOOL_SIGN_IN_RESET_PATH = SCHOOL_WELCOME_RESET_PATH;
export const SCHOOL_SIGN_IN_MAGIC_PATH = SCHOOL_WELCOME_MAGIC_PATH;
export const SCHOOL_SIGN_IN_ACTIVATE_PATH = SCHOOL_WELCOME_ACTIVATE_PATH;
export const PLATFORM_SIGN_IN_PATH = PLATFORM_WELCOME_PATH;

export function schoolWelcomeHref(next?: string): string {
  if (!next) return SCHOOL_WELCOME_PATH;
  return `${SCHOOL_WELCOME_PATH}?next=${encodeURIComponent(next)}`;
}

/** @deprecated use schoolWelcomeHref */
export const schoolSignInHref = schoolWelcomeHref;