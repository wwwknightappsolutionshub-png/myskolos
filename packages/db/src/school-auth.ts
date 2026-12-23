import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { hashToken } from './provisioning.js';
import { hashPassword, verifyPassword } from './password.js';
import { revokePushDevicesForAccount, revokePushDevicesForSession } from './push.js';
import { loginLockoutActive, loginLockoutExpired, LOGIN_LOCKOUT_HOURS } from './login-lockout.js';
import { listAccountRoles } from './school-setup.js';

export interface SchoolAccount {
  id: string;
  emailNormalized: string;
  displayName: string;
  status: string;
}

export type SessionAuthLevel = 'full' | 'enrollment_required';

export interface SessionInfo {
  sessionId: string;
  token: string;
  accountId: string;
  expiresAt: Date;
  authLevel: SessionAuthLevel;
}

export type LoginOutcome =
  | { kind: 'full'; session: SessionInfo }
  | { kind: 'enrollment_required'; session: SessionInfo }
  | { kind: 'mfa_required'; accountId: string; challengeToken: string; challengeExpiresAt: Date };

/**
 * School login lockout: after 3 wrong tries in 5 minutes the email is suspended for
 * {@link LOGIN_LOCKOUT_HOURS} (owner security policy).
 */
export const SCHOOL_LOGIN_MAX_FAILED_ATTEMPTS = 3;
export const SCHOOL_LOGIN_RATE_WINDOW_MINUTES = 5;
export { LOGIN_LOCKOUT_HOURS };
const MAX_FAILED_ATTEMPTS = SCHOOL_LOGIN_MAX_FAILED_ATTEMPTS;
const WINDOW_MINUTES = SCHOOL_LOGIN_RATE_WINDOW_MINUTES;
/** Magic sign-in links expire within 5 minutes (owner security policy). */
export const MAGIC_LINK_TTL_MINUTES = 5;
/** Password-reset links stay short-lived (plain text never stored; hash only in DB). */
export const PASSWORD_RESET_TTL_MINUTES = 15;
export const SESSION_IDLE_CAP_MINUTES = 60;
export const SESSION_ABSOLUTE_CAP_HOURS = 8;

export async function revokeAllSchoolSessions(
  client: PoolClient,
  accountId: string,
): Promise<void> {
  await client.query(
    `UPDATE school_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
    [accountId],
  );
  await revokePushDevicesForAccount(client, accountId);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function createSchoolAccount(
  client: PoolClient,
  input: { email: string; password: string; displayName: string; roleId?: string },
): Promise<SchoolAccount> {
  const emailNormalized = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);
  const id = newId();
  await client.query(
    `INSERT INTO school_accounts (id, email_normalized, password_hash, display_name, status)
     VALUES ($1,$2,$3,$4,'active')`,
    [id, emailNormalized, passwordHash, input.displayName],
  );
  await client.query(`INSERT INTO account_roles (account_id, role_id) VALUES ($1,$2)`, [
    id,
    input.roleId ?? 'school_admin',
  ]);
  return { id, emailNormalized, displayName: input.displayName, status: 'active' };
}

/** Stamp first successful session time (onboarding reminder clock). Idempotent. */
export async function stampFirstLoginAt(
  client: PoolClient,
  accountId: string,
): Promise<void> {
  await client.query(
    `UPDATE school_accounts
     SET first_login_at = COALESCE(first_login_at, now())
     WHERE id = $1`,
    [accountId],
  );
}

async function insertSession(
  client: PoolClient,
  input: {
    accountId: string;
    idleMinutes: number;
    absoluteHours: number;
    authLevel: SessionAuthLevel;
  },
): Promise<SessionInfo> {
  const idleMinutes = Math.min(Math.max(1, input.idleMinutes), SESSION_IDLE_CAP_MINUTES);
  const absoluteHours = Math.min(Math.max(1, input.absoluteHours), SESSION_ABSOLUTE_CAP_HOURS);
  const token = randomBytes(32).toString('base64url');
  const sessionId = newId();
  const expiresAt = new Date(Date.now() + idleMinutes * 60_000);
  const absoluteExpiresAt = new Date(Date.now() + absoluteHours * 3_600_000);
  await client.query(
    `INSERT INTO school_sessions (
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
  await stampFirstLoginAt(client, input.accountId);
  return {
    sessionId,
    token,
    accountId: input.accountId,
    expiresAt,
    authLevel: input.authLevel,
  };
}

export async function issueFullSession(
  client: PoolClient,
  input: { accountId: string; idleMinutes: number; absoluteHours: number },
): Promise<SessionInfo> {
  return insertSession(client, { ...input, authLevel: 'full' });
}

/**
 * PRODUCT-SPEC §4: pupil (`student`) logins use password session only — no mandatory TOTP gate.
 * Any non-student role (or empty role set) still requires MFA enrolment/challenge at login.
 */
export function schoolAccountRolesRequireMandatoryMfa(roles: string[]): boolean {
  if (roles.length === 0) return true;
  return roles.some((roleId) => roleId !== 'student');
}

async function loginOutcomeAfterVerifiedCredential(
  client: PoolClient,
  input: {
    accountId: string;
    mfaEnabled: boolean;
    idleMinutes: number;
    absoluteHours: number;
    createMfaChallenge: (accountId: string) => Promise<{
      token: string;
      expiresAt: Date;
    }>;
  },
): Promise<LoginOutcome> {
  const roles = await listAccountRoles(client, input.accountId);
  if (!schoolAccountRolesRequireMandatoryMfa(roles)) {
    const session = await issueFullSession(client, {
      accountId: input.accountId,
      idleMinutes: input.idleMinutes,
      absoluteHours: input.absoluteHours,
    });
    return { kind: 'full', session };
  }

  if (!input.mfaEnabled) {
    const session = await insertSession(client, {
      accountId: input.accountId,
      idleMinutes: Math.min(input.idleMinutes, 30),
      absoluteHours: Math.min(input.absoluteHours, 2),
      authLevel: 'enrollment_required',
    });
    return { kind: 'enrollment_required', session };
  }

  const challenge = await input.createMfaChallenge(input.accountId);
  return {
    kind: 'mfa_required',
    accountId: input.accountId,
    challengeToken: challenge.token,
    challengeExpiresAt: challenge.expiresAt,
  };
}

export async function loginSchoolAccount(
  client: PoolClient,
  input: {
    email: string;
    password: string;
    idleMinutes: number;
    absoluteHours: number;
    createMfaChallenge: (accountId: string) => Promise<{
      token: string;
      expiresAt: Date;
    }>;
  },
): Promise<LoginOutcome> {
  const emailNormalized = normalizeEmail(input.email);
  await assertNotRateLimited(client, emailNormalized);

  const result = await client.query<{
    id: string;
    password_hash: string;
    status: string;
    mfa_enabled: boolean;
  }>(
    `SELECT id, password_hash, status, mfa_enabled FROM school_accounts WHERE email_normalized = $1`,
    [emailNormalized],
  );

  const row = result.rows[0];
  const ok = row ? await verifyPassword(row.password_hash, input.password) : false;
  // Extra verify against dummy when missing to reduce timing skew
  if (!row) {
    await verifyPassword(
      'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      input.password,
    ).catch(() => false);
  }

  if (!row || !ok || row.status !== 'active') {
    await recordFailedLoginAttempt(client, emailNormalized);
    throw new TenantAccessError('AUTH_FAILED', 'Invalid credentials');
  }

  await client.query(`INSERT INTO login_attempts (email_normalized, success) VALUES ($1, true)`, [
    emailNormalized,
  ]);

  return loginOutcomeAfterVerifiedCredential(client, {
    accountId: row.id,
    mfaEnabled: row.mfa_enabled,
    idleMinutes: input.idleMinutes,
    absoluteHours: input.absoluteHours,
    createMfaChallenge: input.createMfaChallenge,
  });
}

export type SessionResolveOptions = {
  /** When set, extends idle `expires_at` on each successful resolve (capped by absolute expiry). */
  slideIdleMinutes?: number;
};

export async function resolveSession(
  client: PoolClient,
  token: string,
  options?: SessionResolveOptions,
): Promise<{ accountId: string; sessionId: string; authLevel: SessionAuthLevel } | null> {
  const tokenHash = hashToken(token);
  const result = await client.query<{
    id: string;
    account_id: string;
    expires_at: Date;
    absolute_expires_at: Date;
    revoked_at: Date | null;
    status: string;
    auth_level: string;
  }>(
    `SELECT s.id, s.account_id, s.expires_at, s.absolute_expires_at, s.revoked_at, s.auth_level, a.status
     FROM school_sessions s
     JOIN school_accounts a ON a.id = s.account_id
     WHERE s.token_hash = $1`,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row) return null;
  if (row.revoked_at) return null;
  if (row.status !== 'active') return null;
  const now = Date.now();
  if (new Date(row.expires_at).getTime() < now) return null;
  if (new Date(row.absolute_expires_at).getTime() < now) return null;
  const authLevel: SessionAuthLevel =
    row.auth_level === 'enrollment_required' ? 'enrollment_required' : 'full';
  if (options?.slideIdleMinutes) {
    const slideMinutes = Math.min(
      Math.max(1, options.slideIdleMinutes),
      SESSION_IDLE_CAP_MINUTES,
    );
    const nextIdle = new Date(Date.now() + slideMinutes * 60_000);
    const absolute = new Date(row.absolute_expires_at);
    const nextExpires =
      nextIdle.getTime() < absolute.getTime() ? nextIdle : absolute;
    await client.query(
      `UPDATE school_sessions SET expires_at = $2
       WHERE id = $1 AND revoked_at IS NULL`,
      [row.id, nextExpires.toISOString()],
    );
  }
  return { accountId: row.account_id, sessionId: row.id, authLevel };
}

export async function logoutSession(client: PoolClient, token: string): Promise<void> {
  const tokenHash = hashToken(token);
  await revokePushDevicesForSession(client, tokenHash);
  await client.query(
    `UPDATE school_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [tokenHash],
  );
}

export async function suspendSchoolAccount(client: PoolClient, accountId: string): Promise<void> {
  await client.query(`UPDATE school_accounts SET status = 'suspended' WHERE id = $1`, [accountId]);
  await client.query(
    `UPDATE school_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
    [accountId],
  );
  await revokePushDevicesForAccount(client, accountId);
}

export async function expirePasswordResetTokenForTests(
  client: PoolClient,
  token: string,
): Promise<void> {
  await client.query(
    `UPDATE password_reset_tokens SET expires_at = now() - interval '1 minute' WHERE token_hash = $1`,
    [hashToken(token)],
  );
}

export async function createPasswordResetToken(
  client: PoolClient,
  email: string,
): Promise<{ token: string } | null> {
  const emailNormalized = normalizeEmail(email);
  const account = await client.query<{ id: string }>(
    `SELECT id FROM school_accounts WHERE email_normalized = $1 AND status = 'active'`,
    [emailNormalized],
  );
  // Non-disclosing: always appear successful to caller; only return token when account exists (tests use returned token)
  if (!account.rowCount || !account.rows[0]) {
    return null;
  }
  const token = randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO password_reset_tokens (id, account_id, token_hash, expires_at)
     VALUES ($1,$2,$3, now() + ($4 || ' minutes')::interval)`,
    [newId(), account.rows[0].id, hashToken(token), String(PASSWORD_RESET_TTL_MINUTES)],
  );
  return { token };
}

export async function consumePasswordResetToken(
  client: PoolClient,
  token: string,
  newPassword: string,
): Promise<void> {
  const tokenHash = hashToken(token);
  const result = await client.query<{ id: string; account_id: string }>(
    `SELECT id, account_id FROM password_reset_tokens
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
    await client.query(`UPDATE password_reset_tokens SET used_at = now() WHERE id = $1`, [row.id]);
    await client.query(`UPDATE school_accounts SET password_hash = $2 WHERE id = $1`, [
      row.account_id,
      passwordHash,
    ]);
    await revokeAllSchoolSessions(client, row.account_id);
    await client.query(
      `UPDATE school_accounts SET login_locked_at = NULL WHERE id = $1`,
      [row.account_id],
    );
    const emailRow = await client.query<{ email_normalized: string }>(
      `SELECT email_normalized FROM school_accounts WHERE id = $1`,
      [row.account_id],
    );
    const emailNormalized = emailRow.rows[0]?.email_normalized;
    if (emailNormalized) {
      await client.query(`DELETE FROM login_attempts WHERE email_normalized = $1 AND success = false`, [
        emailNormalized,
      ]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

/** Create a short-lived magic sign-in token. Returns null when no active account (non-enumerating). */
export async function createMagicLinkToken(
  client: PoolClient,
  email: string,
): Promise<{ token: string } | null> {
  const emailNormalized = normalizeEmail(email);
  const account = await client.query<{ id: string; login_locked_at: Date | null }>(
    `SELECT id, login_locked_at FROM school_accounts
     WHERE email_normalized = $1 AND status = 'active'`,
    [emailNormalized],
  );
  // Locked accounts must use password reset — do not send a sign-in link (still non-enumerating).
  if (!account.rowCount || !account.rows[0] || account.rows[0].login_locked_at) {
    return null;
  }
  const accountId = account.rows[0].id;
  // Invalidate unused prior links for this account.
  await client.query(
    `UPDATE magic_link_tokens SET used_at = now()
     WHERE account_id = $1 AND used_at IS NULL`,
    [accountId],
  );
  const token = randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO magic_link_tokens (id, account_id, token_hash, expires_at)
     VALUES ($1,$2,$3, now() + ($4 || ' minutes')::interval)`,
    [newId(), accountId, hashToken(token), String(MAGIC_LINK_TTL_MINUTES)],
  );
  return { token };
}

export async function expireMagicLinkTokenForTests(
  client: PoolClient,
  token: string,
): Promise<void> {
  await client.query(
    `UPDATE magic_link_tokens SET expires_at = now() - interval '1 minute' WHERE token_hash = $1`,
    [hashToken(token)],
  );
}

/**
 * Consume a magic sign-in token and continue the same MFA-gated login outcomes as password login.
 * Plain meaning: the email link proves inbox access, not full access — authenticator is still required when enrolled.
 */
export async function consumeMagicLinkLogin(
  client: PoolClient,
  input: {
    token: string;
    idleMinutes: number;
    absoluteHours: number;
    createMfaChallenge: (accountId: string) => Promise<{
      token: string;
      expiresAt: Date;
    }>;
  },
): Promise<LoginOutcome> {
  const tokenHash = hashToken(input.token);
  const result = await client.query<{
    id: string;
    account_id: string;
    email_normalized: string;
    status: string;
    mfa_enabled: boolean;
  }>(
    `SELECT t.id, t.account_id, a.email_normalized, a.status, a.mfa_enabled
     FROM magic_link_tokens t
     JOIN school_accounts a ON a.id = t.account_id
     WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > now()`,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row || row.status !== 'active') {
    if (row?.email_normalized) {
      await assertNotRateLimited(client, row.email_normalized);
      await recordFailedLoginAttempt(client, row.email_normalized);
    }
    throw new TenantAccessError('MAGIC_LINK_INVALID', 'Invalid or expired sign-in link');
  }

  await assertNotRateLimited(client, row.email_normalized);

  await client.query(`UPDATE magic_link_tokens SET used_at = now() WHERE id = $1`, [row.id]);
  await client.query(`INSERT INTO login_attempts (email_normalized, success) VALUES ($1, true)`, [
    row.email_normalized,
  ]);

  return loginOutcomeAfterVerifiedCredential(client, {
    accountId: row.account_id,
    mfaEnabled: row.mfa_enabled,
    idleMinutes: input.idleMinutes,
    absoluteHours: input.absoluteHours,
    createMfaChallenge: input.createMfaChallenge,
  });
}

export async function changeSchoolAccountPassword(
  client: PoolClient,
  input: { accountId: string; currentPassword: string; newPassword: string },
): Promise<void> {
  const row = await client.query<{ password_hash: string; email_normalized: string }>(
    `SELECT password_hash, email_normalized FROM school_accounts WHERE id = $1 AND status = 'active'`,
    [input.accountId],
  );
  const account = row.rows[0];
  if (!account) {
    throw new TenantAccessError('AUTH_FAILED', 'Invalid credentials');
  }
  const ok = await verifyPassword(account.password_hash, input.currentPassword);
  if (!ok) {
    throw new TenantAccessError('AUTH_FAILED', 'Current password is incorrect');
  }
  const passwordHash = await hashPassword(input.newPassword);
  await client.query('BEGIN');
  try {
    await client.query(`UPDATE school_accounts SET password_hash = $2 WHERE id = $1`, [
      input.accountId,
      passwordHash,
    ]);
    await revokeAllSchoolSessions(client, input.accountId);
    await client.query(`UPDATE school_accounts SET login_locked_at = NULL WHERE id = $1`, [
      input.accountId,
    ]);
    await client.query(`DELETE FROM login_attempts WHERE email_normalized = $1 AND success = false`, [
      account.email_normalized,
    ]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

async function clearExpiredLoginLock(client: PoolClient, emailNormalized: string): Promise<void> {
  await client.query(
    `UPDATE school_accounts SET login_locked_at = NULL
     WHERE email_normalized = $1 AND login_locked_at IS NOT NULL
       AND login_locked_at <= now() - ($2 || ' hours')::interval`,
    [emailNormalized, String(LOGIN_LOCKOUT_HOURS)],
  );
}

async function assertNotRateLimited(client: PoolClient, emailNormalized: string): Promise<void> {
  await clearExpiredLoginLock(client, emailNormalized);
  const locked = await client.query<{ login_locked_at: Date | null }>(
    `SELECT login_locked_at FROM school_accounts
     WHERE email_normalized = $1 AND login_locked_at IS NOT NULL`,
    [emailNormalized],
  );
  if (locked.rowCount && locked.rows[0]?.login_locked_at) {
    if (loginLockoutExpired(locked.rows[0].login_locked_at)) {
      await clearExpiredLoginLock(client, emailNormalized);
    } else if (loginLockoutActive(locked.rows[0].login_locked_at)) {
      throw new TenantAccessError(
        'AUTH_LOGIN_LOCKED',
        `Sign-in suspended for ${LOGIN_LOCKOUT_HOURS} hours after failed attempts`,
      );
    }
  }

  const result = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM login_attempts
     WHERE email_normalized = $1 AND success = false
       AND created_at > now() - ($2 || ' minutes')::interval`,
    [emailNormalized, String(WINDOW_MINUTES)],
  );
  const count = Number(result.rows[0]?.c ?? 0);
  if (count >= MAX_FAILED_ATTEMPTS) {
    await client.query(
      `UPDATE school_accounts SET login_locked_at = COALESCE(login_locked_at, now())
       WHERE email_normalized = $1 AND status = 'active'`,
      [emailNormalized],
    );
    throw new TenantAccessError(
      'AUTH_LOGIN_LOCKED',
      `Sign-in suspended for ${LOGIN_LOCKOUT_HOURS} hours after failed attempts`,
    );
  }
}

async function recordFailedLoginAttempt(
  client: PoolClient,
  emailNormalized: string,
): Promise<void> {
  await client.query(`INSERT INTO login_attempts (email_normalized, success) VALUES ($1, false)`, [
    emailNormalized,
  ]);
  const result = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM login_attempts
     WHERE email_normalized = $1 AND success = false
       AND created_at > now() - ($2 || ' minutes')::interval`,
    [emailNormalized, String(WINDOW_MINUTES)],
  );
  if (Number(result.rows[0]?.c ?? 0) >= MAX_FAILED_ATTEMPTS) {
    await client.query(
      `UPDATE school_accounts SET login_locked_at = COALESCE(login_locked_at, now())
       WHERE email_normalized = $1 AND status = 'active'`,
      [emailNormalized],
    );
    throw new TenantAccessError(
      'AUTH_LOGIN_LOCKED',
      `Sign-in suspended for ${LOGIN_LOCKOUT_HOURS} hours after failed attempts`,
    );
  }
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
