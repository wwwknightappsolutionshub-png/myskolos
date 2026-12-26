/** Canonical credential POST paths (HTTP, including /api/v1 prefix). */
export const SCHOOL_AUTH_SESSION_API = '/api/v1/auth/session';
export const PLATFORM_AUTH_SESSION_API = '/api/v1/platform/auth/session';

export const SCHOOL_AUTH_LOGIN_API_RETIRED = '/api/v1/auth/login';
export const PLATFORM_AUTH_LOGIN_API_RETIRED = '/api/v1/platform/auth/login';

/** POST paths that mint or consume credentials — deny scripted clients at edge and API. */
export const SENSITIVE_AUTH_POST_PATHS = [
  SCHOOL_AUTH_SESSION_API,
  SCHOOL_AUTH_LOGIN_API_RETIRED,
  PLATFORM_AUTH_SESSION_API,
  PLATFORM_AUTH_LOGIN_API_RETIRED,
  '/api/v1/auth/password-reset/request',
  '/api/v1/auth/password-reset/confirm',
  '/api/v1/auth/magic-link/request',
  '/api/v1/auth/magic-link/consume',
  '/api/v1/platform/auth/password-reset/request',
  '/api/v1/platform/auth/password-reset/confirm',
] as const;