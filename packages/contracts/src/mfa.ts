import { z } from 'zod';

export const mfaTotpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'TOTP must be exactly 6 digits');

export const mfaRecoveryCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/, 'Recovery code format invalid');

export const mfaEnrollConfirmSchema = z
  .object({
    code: mfaTotpCodeSchema,
  })
  .strict();

export const mfaChallengeTotpSchema = z
  .object({
    code: mfaTotpCodeSchema,
  })
  .strict();

export const mfaChallengeRecoverySchema = z
  .object({
    recoveryCode: mfaRecoveryCodeSchema,
  })
  .strict();

export const mfaAdminResetSchema = z
  .object({
    accountId: z.string().uuid(),
  })
  .strict();

export const mfaOpenApiPaths = {
  '/api/v1/auth/mfa/enroll/start': {
    post: {
      summary: 'Start TOTP enrollment (enrollment_required or full session)',
      security: [{ cookieAuth: [] }],
    },
  },
  '/api/v1/auth/mfa/enroll/confirm': {
    post: {
      summary: 'Confirm TOTP enrollment; returns one-time recovery codes',
      security: [{ cookieAuth: [] }],
    },
  },
  '/api/v1/auth/mfa/challenge': {
    post: {
      summary: 'Complete MFA challenge with TOTP after password login',
    },
  },
  '/api/v1/auth/mfa/challenge/recovery': {
    post: {
      summary: 'Complete MFA challenge with a single-use recovery code',
    },
  },
  '/api/v1/auth/mfa/admin/reset': {
    post: {
      summary: 'School admin resets MFA for another account in the same school',
      security: [{ cookieAuth: [] }],
    },
  },
  '/api/v1/platform/auth/session': {
    post: {
      summary: 'Platform-admin password login; returns mfa_required or enrollment_required',
    },
  },
  '/api/v1/platform/auth/mfa/challenge': {
    post: { summary: 'Platform-admin TOTP challenge after password' },
  },
  '/api/v1/platform/auth/mfa/challenge/recovery': {
    post: { summary: 'Platform-admin recovery-code challenge' },
  },
  '/api/v1/platform/auth/mfa/enroll/start': {
    post: {
      summary: 'Start platform-admin TOTP enrollment',
      security: [{ platformCookieAuth: [] }],
    },
  },
  '/api/v1/platform/auth/mfa/enroll/confirm': {
    post: {
      summary: 'Confirm platform-admin TOTP enrollment',
      security: [{ platformCookieAuth: [] }],
    },
  },
  '/api/v1/platform/auth/mfa/admin/reset': {
    post: {
      summary: 'Platform admin resets MFA for another platform account',
      security: [{ platformCookieAuth: [] }],
    },
  },
  '/api/v1/platform/auth/bootstrap': {
    post: {
      summary: 'Create the first platform admin when none exist (PLATFORM_BOOTSTRAP_SECRET)',
    },
  },
  '/api/v1/platform/auth/password-reset/request': {
    post: { summary: 'Request platform-admin password reset email (non-enumerating)' },
  },
  '/api/v1/platform/auth/password-reset/confirm': {
    post: { summary: 'Complete platform-admin password reset with one-time token' },
  },
} as const;
