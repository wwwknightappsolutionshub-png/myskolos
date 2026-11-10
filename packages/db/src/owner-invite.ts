/**
 * School-owner invite after platform provisioning.
 * Invited account cannot log in until password is set via one-time token.
 */
import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { hashPassword } from './password.js';
import { hashToken } from './provisioning.js';
import {
  issueFullSession,
  normalizeEmail,
  type SchoolAccount,
  type SessionInfo,
} from './school-auth.js';

/** Unusable placeholder hash until the owner sets a real password. */
async function unusablePasswordHash(): Promise<string> {
  return hashPassword(`invite-lock-${randomBytes(24).toString('base64url')}`);
}

export async function createInvitedSchoolOwner(
  client: PoolClient,
  input: {
    email: string;
    displayName: string;
    phoneE164?: string | null;
  },
): Promise<SchoolAccount> {
  const emailNormalized = normalizeEmail(input.email);
  if (!emailNormalized || !emailNormalized.includes('@')) {
    throw new TenantAccessError('INVALID_EMAIL', 'Owner email is required');
  }
  const displayName = input.displayName.trim();
  if (!displayName) {
    throw new TenantAccessError('INVALID_NAME', 'Owner name is required');
  }
  const phone = input.phoneE164?.trim() || null;
  const id = newId();
  const passwordHash = await unusablePasswordHash();
  await client.query(
    `INSERT INTO school_accounts (
       id, email_normalized, password_hash, display_name, status, phone_e164, mfa_enabled
     ) VALUES ($1,$2,$3,$4,'invited',$5,false)`,
    [id, emailNormalized, passwordHash, displayName, phone],
  );
  await client.query(`INSERT INTO account_roles (account_id, role_id) VALUES ($1,'school_admin')`, [
    id,
  ]);
  return { id, emailNormalized, displayName, status: 'invited' };
}

export async function createOwnerInviteToken(
  client: PoolClient,
  accountId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await client.query(
    `INSERT INTO owner_invite_tokens (id, account_id, token_hash, expires_at)
     VALUES ($1,$2,$3,$4)`,
    [newId(), accountId, hashToken(token), expiresAt.toISOString()],
  );
  return { token, expiresAt };
}

/**
 * Consume invite: set password, activate account, issue session.
 * MFA may still be enrollment_required on next privileged flows — session is enrollment_required until MFA.
 */
export async function consumeOwnerInviteAndLogin(
  client: PoolClient,
  input: {
    token: string;
    newPassword: string;
    idleMinutes: number;
    absoluteHours: number;
  },
): Promise<{ accountId: string; session: SessionInfo }> {
  const password = String(input.newPassword ?? '');
  if (password.length < 10) {
    throw new TenantAccessError('PASSWORD_WEAK', 'Password must be at least 10 characters');
  }
  const tokenHash = hashToken(input.token);
  const result = await client.query<{ id: string; account_id: string }>(
    `SELECT id, account_id FROM owner_invite_tokens
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row) {
    throw new TenantAccessError('INVITE_INVALID', 'Invalid or expired invite link');
  }

  const account = await client.query<{ id: string; status: string; mfa_enabled: boolean }>(
    `SELECT id, status, mfa_enabled FROM school_accounts WHERE id = $1`,
    [row.account_id],
  );
  const acc = account.rows[0];
  if (!acc || (acc.status !== 'invited' && acc.status !== 'active')) {
    throw new TenantAccessError('INVITE_INVALID', 'Invite account is not eligible');
  }

  const passwordHash = await hashPassword(password);
  await client.query('BEGIN');
  try {
    await client.query(`UPDATE owner_invite_tokens SET used_at = now() WHERE id = $1`, [row.id]);
    await client.query(
      `UPDATE school_accounts
       SET password_hash = $2, status = 'active', login_locked_at = NULL
       WHERE id = $1`,
      [acc.id, passwordHash],
    );
    await client.query(
      `UPDATE school_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`,
      [acc.id],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }

  const session = await issueFullSession(client, {
    accountId: acc.id,
    idleMinutes: input.idleMinutes,
    absoluteHours: input.absoluteHours,
  });
  // New owners typically lack MFA — re-issue as enrollment_required for security parity with login.
  if (!acc.mfa_enabled) {
    await client.query(`UPDATE school_sessions SET auth_level = 'enrollment_required' WHERE id = $1`, [
      session.sessionId,
    ]);
    return {
      accountId: acc.id,
      session: { ...session, authLevel: 'enrollment_required' },
    };
  }
  return { accountId: acc.id, session };
}
