import { z } from 'zod';

/**
 * Environment schema. Fail closed on missing critical values.
 * Never log parsed secret field values.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_PUBLIC_URL: z.string().url(),
  API_INTERNAL_URL: z.string().url(),
  API_PUBLIC_URL: z.string().url(),
  CONTROL_DATABASE_URL: z.string().min(1),
  CONTROL_DATABASE_POOL_MAX: z.coerce.number().int().positive().default(5),
  TENANT_DATABASE_POOL_CACHE_MAX: z.coerce.number().int().positive().default(20),
  TENANT_DATABASE_POOL_MAX_PER_TENANT: z.coerce.number().int().positive().default(2),
  TENANT_DATABASE_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  TENANT_DATABASE_ACQUIRE_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
  /** Local/dev trusted host suffix, e.g. `.localhost` — OD-07 production domains remain OPEN */
  TRUSTED_HOST_SUFFIX: z.string().default('.localhost'),
  SESSION_COOKIE_NAME: z.string().default('school_session'),
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().positive().default(5),
  SESSION_ABSOLUTE_TIMEOUT_HOURS: z.coerce.number().int().positive().default(8),
  /** Short-lived MFA challenge cookie after password success (host-only). */
  MFA_CHALLENGE_COOKIE_NAME: z.string().default('ms_mfa_challenge'),
  /** Control-plane platform administrator session (host-only; separate from school_session). */
  PLATFORM_SESSION_COOKIE_NAME: z.string().default('platform_session'),
  /** Short-lived platform MFA challenge cookie after platform password success. */
  PLATFORM_MFA_CHALLENGE_COOKIE_NAME: z.string().default('ms_platform_mfa_challenge'),
  /**
   * Out-of-band secret for first platform-admin bootstrap and local MFA break-glass reset.
   * Required length when used; never log. Production break-glass also needs ALLOW_PLATFORM_MFA_BREAK_GLASS=1.
   */
  PLATFORM_BOOTSTRAP_SECRET: z.string().min(32).optional(),
  ALLOW_PLATFORM_MFA_BREAK_GLASS: z.enum(['0', '1']).optional(),
  /**
   * Shared secret for controlled school provisioning (HTTP header). Minimum 32 chars when set.
   * Never expose to the browser — web server actions / ops tooling only.
   */
  TENANT_PROVISIONING_SECRET: z.string().min(32).optional(),
  /**
   * Shared secret for marketing contact ingest (Next BFF → API). Min 32 when set.
   * Required in production — public contact form persistence fails closed without it.
   */
  MARKETING_CONTACT_INGEST_SECRET: z.string().min(32).optional(),
  CSRF_SECRET: z.string().min(16),
  /** AES key material for MFA TOTP secrets at rest (base64 32-byte or scrypt-derived). */
  APP_ENCRYPTION_KEY: z.string().min(16),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  EMAIL_PROVIDER: z.string().default('disabled'),
  /**
   * Operator mailboxes (MySkolOS demo/production). SMTP_* supplies the shared relay;
   * set SMTP_PASSWORD in the server `.env` only (wired as env:SMTP_PASSWORD in DB).
   */
  MAILBOX_CONNECT: z.string().email().optional(),
  MAILBOX_NOREPLY: z.string().email().optional(),
  MAILBOX_SUPPORT: z.string().email().optional(),
  MAILBOX_ALERTS: z.string().email().optional(),
  PLATFORM_EMAIL_MODE: z.enum(['disabled', 'outbox', 'smtp']).optional(),
  SMTP_HOST: z.string().max(253).optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: z.string().max(254).optional(),
  SMTP_SECURE: z.enum(['0', '1']).optional(),
  SMS_PROVIDER: z.string().default('disabled'),
  PAYMENT_PROVIDER: z.string().default('manual'),
  /** Superuser URL used only by local provisioning/migrations — never accept from clients */
  LOCAL_PG_ADMIN_URL: z.string().optional(),
  /**
   * Comma-separated browser origins allowed for credentialed/CSRF-protected requests.
   * Defaults to APP_PUBLIC_URL only. Never use `*`.
   */
  WEB_ORIGIN_ALLOWLIST: z.string().optional(),
  /** Cookie name for double-submit CSRF (HttpOnly token cookie; value also returned to client). */
  CSRF_COOKIE_NAME: z.string().default('ms_csrf'),
  /**
   * Private file root for LocalPrivateObjectStore (outside web root).
   * Optional — defaults to `.data/private-files` under cwd.
   */
  PRIVATE_FILE_ROOT: z.string().optional(),
  /** Directory of local backup artifacts. Not an off-host production destination. */
  LOCAL_BACKUP_ROOT: z.string().optional(),
  /**
   * Malware scanner mode. Default `unavailable` fails closed for publication.
   * `test_fixture` is local/test only (rejected in production) and is NOT a malware product.
   * `orchestrated` / `clamav` run built-in safety + ClamAV daemon + local clamscan fallback.
   * Built-in no-match results never authorize acceptance; trusted ClamAV clean is required.
   */
  FILE_SCANNER: z
    .enum(['unavailable', 'test_fixture', 'orchestrated', 'clamav'])
    .default('unavailable'),
  /** ClamAV daemon host — loopback only unless CLAMAV_ALLOW_NON_LOOPBACK=1. */
  CLAMAV_DAEMON_HOST: z.string().optional(),
  CLAMAV_DAEMON_PORT: z.coerce.number().int().positive().optional(),
  /** Absolute path to clamscan.exe / clamscan for standalone fallback. */
  CLAMAV_CLAMSCAN_PATH: z.string().optional(),
  /** Optional signature database directory for freshness checks. */
  CLAMAV_DB_PATH: z.string().optional(),
  CLAMAV_SIGNATURE_MAX_AGE_HOURS: z.coerce.number().int().positive().optional(),
  CLAMAV_ALLOW_NON_LOOPBACK: z.enum(['0', '1']).optional(),
  FILE_SCAN_MAX_BYTES: z.coerce.number().int().positive().optional(),
  FILE_SCAN_TIMEOUT_MS: z.coerce.number().int().positive().optional(),
  FILE_SCAN_CONCURRENCY: z.coerce.number().int().positive().optional(),
  /** OD-25 candidate — document upload byte cap (engineering default 5 MiB). */
  DOC_MAX_BYTES: z.coerce.number().int().positive().optional(),
  /** OD-25 candidate — import CSV byte cap. */
  IMPORT_MAX_BYTES: z.coerce.number().int().positive().optional(),
  /** OD-25 candidate — import max data rows. */
  IMPORT_MAX_ROWS: z.coerce.number().int().positive().optional(),
  /**
   * OD-25 candidate — uploads per tenant:account per hour (in-process Map; not cross-replica).
   * Engineering default applied in API when unset (60). Not a binding product quota.
   */
  FILE_UPLOAD_RATE_PER_HOUR: z.coerce.number().int().positive().optional(),
  /** Public result-checker PIN attempts per tenant host + IP per minute (in-process; default 12). */
  RESULT_PIN_CHECK_RATE_PER_MINUTE: z.coerce.number().int().positive().optional(),
  /**
   * Deployment posture. `staging` / `production` require HTTPS public URL, non-localhost
   * trusted host suffix, and (with NODE_ENV=production) orchestrated/clamav scanner.
   * Does not invent a public hostname — operator supplies TRUSTED_HOST_SUFFIX + URLs.
   */
  DEPLOYMENT_PROFILE: z.enum(['local', 'staging', 'production']).optional(),
  /** Bind address for the API process. Default loopback — put TLS reverse proxy in front. */
  API_LISTEN_HOST: z.string().optional(),
  /**
   * Set to 1 only when TLS is terminated at a trusted reverse proxy and APP_PUBLIC_URL is https.
   * Enables Strict-Transport-Security (HSTS) response header.
   */
  HTTPS_TRUSTED_PROXY: z.enum(['0', '1']).optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  if (String(source.NODE_DEBUG ?? '').trim()) {
    throw new Error(
      'Environment validation failed:\nNODE_DEBUG: debug mode is forbidden for MySkolOS runtimes',
    );
  }
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    // Do not include env values in the error payload
    throw new Error(`Environment validation failed:\n${issues.join('\n')}`);
  }
  const env = parsed.data;
  const profile = env.DEPLOYMENT_PROFILE ?? (env.NODE_ENV === 'production' ? 'production' : 'local');
  const stagingOrProd = profile === 'staging' || profile === 'production' || env.NODE_ENV === 'production';

  // Phase 3 / FILE-01: production must not boot on unavailable or test_fixture scanners.
  if (env.NODE_ENV === 'production') {
    if (env.FILE_SCANNER === 'unavailable' || env.FILE_SCANNER === 'test_fixture') {
      throw new Error(
        'Environment validation failed:\nFILE_SCANNER: production requires orchestrated or clamav (unavailable/test_fixture forbidden)',
      );
    }
    // Lab-only: never expose password-reset tokens in HTTP headers on a production host.
    if (String(source.TEST_EXPOSE_RESET_TOKENS ?? '').trim() === '1') {
      throw new Error(
        'Environment validation failed:\nTEST_EXPOSE_RESET_TOKENS: forbidden when NODE_ENV=production',
      );
    }
    if (env.LOG_LEVEL === 'debug' || env.LOG_LEVEL === 'trace') {
      throw new Error(
        'Environment validation failed:\nLOG_LEVEL: production rejects debug and trace logging',
      );
    }
  }

  if (stagingOrProd) {
    if (env.LOG_LEVEL === 'debug' || env.LOG_LEVEL === 'trace') {
      throw new Error(
        'Environment validation failed:\nLOG_LEVEL: staging/production reject debug and trace logging',
      );
    }
    if (!isHttpsUrl(env.APP_PUBLIC_URL) || !isHttpsUrl(env.API_PUBLIC_URL)) {
      throw new Error(
        'Environment validation failed:\nAPP_PUBLIC_URL/API_PUBLIC_URL: staging/production require https:// public URLs (TLS at reverse proxy)',
      );
    }
    if (env.TRUSTED_HOST_SUFFIX === '.localhost' || env.TRUSTED_HOST_SUFFIX === 'localhost') {
      throw new Error(
        'Environment validation failed:\nTRUSTED_HOST_SUFFIX: staging/production forbid .localhost — set the staging/production host suffix',
      );
    }
    if (!env.WEB_ORIGIN_ALLOWLIST?.trim()) {
      throw new Error(
        'Environment validation failed:\nWEB_ORIGIN_ALLOWLIST: required for staging/production (comma-separated https origins)',
      );
    }
  }

  if (env.NODE_ENV === 'production') {
    const marketingSecret = String(source.MARKETING_CONTACT_INGEST_SECRET ?? '').trim();
    if (marketingSecret.length < 32) {
      throw new Error(
        'Environment validation failed:\nMARKETING_CONTACT_INGEST_SECRET: required in production (min 32 chars; match on web and api)',
      );
    }
  }

  return env;
}
