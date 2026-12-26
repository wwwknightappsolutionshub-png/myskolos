/**
 * Platform-administrator credentials and sessions (control plane only).
 */
import { randomBytes } from 'node:crypto';
import { PASSWORD_RESET_TTL_MINUTES } from './school-auth.js';
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { hashToken } from './provisioning.js';
import { hashPassword, verifyPassword } from './password.js';
import { createPlatformMfaChallenge } from './platform-mfa.js';
import { loginLockoutActive, loginLockoutExpired, LOGIN_LOCKOUT_HOURS } from './login-lockout.js';

export type PlatformSessionAuthLevel = 'full' | 'enrollment_required';

export interface PlatformSessionInfo {
  sessionId: string;
  token: string;
  accountId: string;
  expiresAt: Date;
  authLevel: PlatformSessionAuthLevel;
}

export type PlatformLoginOutcome =
  | { kind: 'enrollment_required'; session: PlatformSessionInfo }
  | {
      kind: 'mfa_required';
      accountId: string;
      challengeToken: string;
      challengeExpiresAt: Date;
    };

type ControlClient = Pool | PoolClient;

/** Platform login: 3 failures in 5 minutes suspends the email for {@link LOGIN_LOCKOUT_HOURS}. */
export const PLATFORM_LOGIN_MAX_FAILED_ATTEMPTS = 3;
export const PLATFORM_LOGIN_RATE_WINDOW_MINUTES = 5;
export { LOGIN_LOCKOUT_HOURS };
const MAX_FAILED_ATTEMPTS = PLATFORM_LOGIN_MAX_FAILED_ATTEMPTS;
const WINDOW_MINUTES = PLATFORM_LOGIN_RATE_WINDOW_MINUTES;
const PLATFORM_SESSION_IDLE_CAP_MINUTES = 60;
const PLATFORM_SESSION_ABSOLUTE_CAP_HOURS = 8;

export function normalizePlatformEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function clearExpiredPlatformLoginLock(
  client: ControlClient,
  emailNormalized: string,
): Promise<void> {
  await client.query(
    `UPDATE platform_accounts SET login_locked_at = NULL
     WHERE email_normalized = $1 AND login_locked_at IS NOT NULL
       AND login_locked_at <= now() - ($2 || ' hours')::interval`,
    [emailNormalized, String(LOGIN_LOCKOUT_HOURS)],
  );
}

async function assertNotRateLimited(client: ControlClient, emailNormalized: string): Promise<void> {
  await clearExpiredPlatformLoginLock(client, emailNormalized);
  const locked = await client.query<{ login_locked_at: Date | null }>(
    `SELECT login_locked_at FROM platform_accounts
     WHERE email_normalized = $1 AND login_locked_at IS NOT NULL`,
    [emailNormalized],
  );
  if (locked.rowCount && locked.rows[0]?.login_locked_at) {
    if (loginLockoutExpired(locked.rows[0].login_locked_at)) {
      await clearExpiredPlatformLoginLock(client, emailNormalized);
    } else if (loginLockoutActive(locked.rows[0].login_locked_at)) {
      throw new TenantAccessError(
        'AUTH_LOGIN_LOCKED',
        `Sign-in suspended for ${LOGIN_LOCKOUT_HOURS} hours after failed attempts`,
      );
    }
  }

  const result = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM platform_login_attempts
     WHERE email_normalized = $1 AND success = false
       AND created_at > now() - ($2 || ' minutes')::interval`,
    [emailNormalized, String(WINDOW_MINUTES)],
  );
  if (Number(result.rows[0]?.c ?? 0) >= MAX_FAILED_ATTEMPTS) {
    await client.query(
      `UPDATE platform_accounts SET login_locked_at = COALESCE(login_locked_at, now())
       WHERE email_normalized = $1 AND status = 'active'`,
      [emailNormalized],
    );
    throw new TenantAccessError(
      'AUTH_LOGIN_LOCKED',
      `Sign-in suspended for ${LOGIN_LOCKOUT_HOURS} hours after failed attempts`,
    );
  }
}

async function insertSession(
  client: ControlClient,
  input: {
    accountId: string;
    idleMinutes: number;
    absoluteHours: number;
    authLevel: PlatformSessionAuthLevel;
  },
): Promise<PlatformSessionInfo> {
  const idleMinutes = Math.min(Math.max(1, input.idleMinutes), PLATFORM_SESSION_IDLE_CAP_MINUTES);
  const absoluteHours = Math.min(Math.max(1, input.absoluteHours), PLATFORM_SESSION_ABSOLUTE_CAP_HOURS);
  const token = randomBytes(32).toString('base64url');
  const sessionId = newId();
  const expiresAt = new Date(Date.now() + idleMinutes * 60_000);
  const absoluteExpiresAt = new Date(Date.now() + absoluteHours * 3_600_000);
  await client.query(
    `INSERT INTO platform_sessions (
       id, account_id, token_hash, expires_at, absolute_expires_at, auth_level
     ) VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      sessionId,
      input.accountId,
      hashToken(token),
      expiresAt.toISOString(),
      absoluteExpiresAt.toISOString(),
      input.authLevel,
    ],
  );
  return {
    sessionId,
    token,
    accountId: input.accountId,
    expiresAt,
    authLevel: input.authLevel,
  };
}

export async function issuePlatformFullSession(
  client: ControlClient,
  input: { accountId: string; idleMinutes: number; absoluteHours: number },
): Promise<PlatformSessionInfo> {
  return insertSession(client, { ...input, authLevel: 'full' });
}

export async function issuePlatformEnrollmentSession(
  client: ControlClient,
  input: { accountId: string; idleMinutes: number; absoluteHours: number },
): Promise<PlatformSessionInfo> {
  return insertSession(client, {
    accountId: input.accountId,
    idleMinutes: Math.min(input.idleMinutes, 30),
    absoluteHours: Math.min(input.absoluteHours, 2),
    authLevel: 'enrollment_required',
  });
}

export async function createPlatformAccount(
  client: ControlClient,
  input: { email: string; password: string },
): Promise<{ id: string; emailNormalized: string }> {
  const emailNormalized = normalizePlatformEmail(input.email);
  const id = newId();
  const passwordHash = await hashPassword(input.password);
  await client.query(
    `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
     VALUES ($1,$2,$3,'active', false)`,
    [id, emailNormalized, passwordHash],
  );
  return { id, emailNormalized };
}

export async function countPlatformAccounts(client: ControlClient): Promise<number> {
  const result = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM platform_accounts`,
  );
  return Number(result.rows[0]?.c ?? 0);
}

export async function loginPlatformAccount(
  client: ControlClient,
  input: {
    email: string;
    password: string;
    idleMinutes: number;
    absoluteHours: number;
  },
): Promise<PlatformLoginOutcome> {
  const emailNormalized = normalizePlatformEmail(input.email);
  await assertNotRateLimited(client, emailNormalized);

  const result = await client.query<{
    id: string;
    password_hash: string;
    status: string;
    mfa_enabled: boolean;
  }>(
    `SELECT id, password_hash, status, mfa_enabled FROM platform_accounts WHERE email_normalized = $1`,
    [emailNormalized],
  );
  const row = result.rows[0];
  const ok = row ? await verifyPassword(row.password_hash, input.password) : false;
  if (!row) {
    await verifyPassword(
      'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      input.password,
    ).catch(() => false);
  }
  if (!row || !ok || row.status !== 'active') {
    await client.query(
      `INSERT INTO platform_login_attempts (email_normalized, success) VALUES ($1, false)`,
      [emailNormalized],
    );
    const failed = await client.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM platform_login_attempts
       WHERE email_normalized = $1 AND success = false
         AND created_at > now() - ($2 || ' minutes')::interval`,
      [emailNormalized, String(WINDOW_MINUTES)],
    );
    if (Number(failed.rows[0]?.c ?? 0) >= MAX_FAILED_ATTEMPTS) {
      await client.query(
        `UPDATE platform_accounts SET login_locked_at = COALESCE(login_locked_at, now())
         WHERE email_normalized = $1 AND status = 'active'`,
        [emailNormalized],
      );
      throw new TenantAccessError(
        'AUTH_LOGIN_LOCKED',
        `Sign-in suspended for ${LOGIN_LOCKOUT_HOURS} hours after failed attempts`,
      );
    }
    throw new TenantAccessError('AUTH_FAILED', 'Invalid credentials');
  }
  await client.query(
    `INSERT INTO platform_login_attempts (email_normalized, success) VALUES ($1, true)`,
    [emailNormalized],
  );

  if (!row.mfa_enabled) {
    const session = await insertSession(client, {
      accountId: row.id,
      idleMinutes: Math.min(input.idleMinutes, 30),
      absoluteHours: Math.min(input.absoluteHours, 2),
      authLevel: 'enrollment_required',
    });
    return { kind: 'enrollment_required', session };
  }

  const challenge = await createPlatformMfaChallenge(client, row.id);
  return {
    kind: 'mfa_required',
    accountId: row.id,
    challengeToken: challenge.token,
    challengeExpiresAt: challenge.expiresAt,
  };
}

export type PlatformSessionResolveOptions = {
  slideIdleMinutes?: number;
};

export async function resolvePlatformSession(
  client: ControlClient,
  token: string,
  options?: PlatformSessionResolveOptions,
): Promise<{ accountId: string; sessionId: string; authLevel: PlatformSessionAuthLevel } | null> {
  if (!token) return null;
  const result = await client.query<{
    id: string;
    account_id: string;
    expires_at: Date;
    absolute_expires_at: Date;
    revoked_at: Date | null;
    auth_level: string;
    status: string;
    mfa_enabled: boolean;
  }>(
    `SELECT s.id, s.account_id, s.expires_at, s.absolute_expires_at, s.revoked_at, s.auth_level,
            a.status, a.mfa_enabled
     FROM platform_sessions s
     JOIN platform_accounts a ON a.id = s.account_id
     WHERE s.token_hash = $1`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  if (!row || row.revoked_at || row.status !== 'active') return null;
  const now = Date.now();
  if (
    new Date(row.expires_at).getTime() < now ||
    new Date(row.absolute_expires_at).getTime() < now
  ) {
    return null;
  }
  const authLevel: PlatformSessionAuthLevel =
    row.auth_level === 'enrollment_required' ? 'enrollment_required' : 'full';
  if (authLevel === 'full' && !row.mfa_enabled) {
    return null;
  }
  if (options?.slideIdleMinutes) {
    const slideMinutes = Math.min(
      Math.max(1, options.slideIdleMinutes),
      PLATFORM_SESSION_IDLE_CAP_MINUTES,
    );
    const nextIdle = new Date(Date.now() + slideMinutes * 60_000);
    const absolute = new Date(row.absolute_expires_at);
    const nextExpires =
      nextIdle.getTime() < absolute.getTime() ? nextIdle : absolute;
    await client.query(
      `UPDATE platform_sessions SET expires_at = $2
       WHERE id = $1 AND revoked_at IS NULL`,
      [row.id, nextExpires.toISOString()],
    );
  }
  return { accountId: row.account_id, sessionId: row.id, authLevel };
}

export async function revokePlatformSession(client: ControlClient, token: string): Promise<void> {
  await client.query(
    `UPDATE platform_sessions SET revoked_at = now()
     WHERE token_hash = $1 AND revoked_at IS NULL`,
    [hashToken(token)],
  );
}

async function writePlatformAuthAudit(
  client: ControlClient,
  action: string,
  outcome: string,
  meta: Record<string, unknown>,
): Promise<void> {
  await client.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, action, outcome, meta)
     VALUES ($1,'platform_account', NULL, $2, $3, $4::jsonb)`,
    [newId(), action, outcome, JSON.stringify(meta)],
  );
}

export async function revokeAllPlatformSessions(
  client: ControlClient,
  accountId: string,
): Promise<void> {
  await client.query(
    `UPDATE platform_sessions SET revoked_at = now()
     WHERE account_id = $1 AND revoked_at IS NULL`,
    [accountId],
  );
}

/** Non-enumerating: returns token only when an active platform account exists. */
export async function createPlatformPasswordResetToken(
  client: ControlClient,
  email: string,
): Promise<{ token: string; emailNormalized: string } | null> {
  const emailNormalized = normalizePlatformEmail(email);
  const account = await client.query<{ id: string }>(
    `SELECT id FROM platform_accounts WHERE email_normalized = $1 AND status = 'active'`,
    [emailNormalized],
  );
  if (!account.rowCount || !account.rows[0]) {
    return null;
  }
  const accountId = account.rows[0].id;
  await client.query(
    `UPDATE platform_password_reset_tokens SET used_at = now()
     WHERE account_id = $1 AND used_at IS NULL`,
    [accountId],
  );
  const token = randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO platform_password_reset_tokens (id, account_id, token_hash, expires_at)
     VALUES ($1,$2,$3, now() + ($4 || ' minutes')::interval)`,
    [newId(), accountId, hashToken(token), String(PASSWORD_RESET_TTL_MINUTES)],
  );
  await writePlatformAuthAudit(client, 'platform.security.password_reset_requested', 'ok', {
    email: emailNormalized,
  });
  return { token, emailNormalized };
}

export async function consumePlatformPasswordResetToken(
  client: ControlClient,
  token: string,
  newPassword: string,
): Promise<void> {
  if (newPassword.length < 12) {
    throw new TenantAccessError('PASSWORD_WEAK', 'Password must be at least 12 characters');
  }
  const tokenHash = hashToken(token);
  const result = await client.query<{ id: string; account_id: string }>(
    `SELECT id, account_id FROM platform_password_reset_tokens
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row) {
    throw new TenantAccessError('RESET_INVALID', 'Invalid or expired reset token');
  }
  const passwordHash = await hashPassword(newPassword);
  await client.query('BEGIN');
  try {
    await client.query(`UPDATE platform_password_reset_tokens SET used_at = now() WHERE id = $1`, [
      row.id,
    ]);
    await client.query(
      `UPDATE platform_accounts SET password_hash = $2, login_locked_at = NULL WHERE id = $1`,
      [row.account_id, passwordHash],
    );
    await revokeAllPlatformSessions(client, row.account_id);
    await client.query(`DELETE FROM platform_login_attempts WHERE email_normalized IN (
      SELECT email_normalized FROM platform_accounts WHERE id = $1
    ) AND success = false`, [row.account_id]);
    await client.query('COMMIT');
    await writePlatformAuthAudit(client, 'platform.security.password_reset_completed', 'ok', {
      accountId: row.account_id,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function getPlatformAccountSummary(
  client: ControlClient,
  accountId: string,
): Promise<{ email: string; mfaEnabled: boolean } | null> {
  const result = await client.query<{ email_normalized: string; mfa_enabled: boolean }>(
    `SELECT email_normalized, mfa_enabled FROM platform_accounts WHERE id = $1 AND status = 'active'`,
    [accountId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { email: row.email_normalized, mfaEnabled: row.mfa_enabled };
}
