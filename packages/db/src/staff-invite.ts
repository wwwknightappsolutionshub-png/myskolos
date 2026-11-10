/**
 * School-admin staff invite: invited account cannot log in until the one-time
 * hashed token is consumed. Plaintext token is never persisted.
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
  type SessionInfo,
} from './school-auth.js';
import { accountHasRole } from './school-setup.js';
import {
  STAFF_ROLE_LABELS,
  createStaffProfile,
  staffProfileForAccount,
} from './staff.js';

export const STAFF_INVITE_ROLES = [
  'teacher',
  'school_admin',
  'bursar',
  'health_officer',
  'librarian',
  'house_master',
  'storekeeper',
  'driver',
  'bus_coordinator',
] as const;
export type StaffInviteRoleId = (typeof STAFF_INVITE_ROLES)[number];

export const STAFF_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const STAFF_INVITE_MAX_PER_HOUR = 30;

async function unusablePasswordHash(): Promise<string> {
  return hashPassword(`staff-invite-lock-${randomBytes(24).toString('base64url')}`);
}

function assertInviteRole(role: string): asserts role is StaffInviteRoleId {
  if (!(STAFF_INVITE_ROLES as readonly string[]).includes(role)) {
    throw new TenantAccessError('STAFF_INVITE_ROLE_INVALID', 'That role cannot be invited');
  }
}

function displayNameFrom(input: {
  givenName?: string | null;
  familyName?: string | null;
  email: string;
}): string {
  const given = input.givenName?.trim() ?? '';
  const family = input.familyName?.trim() ?? '';
  const joined = `${given} ${family}`.trim();
  if (joined) return joined.slice(0, 120);
  const local = input.email.split('@')[0] ?? 'Staff';
  return local.slice(0, 80) || 'Staff';
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
}

export async function inviteStaffMember(
  client: PoolClient,
  actorId: string,
  input: {
    email: string;
    role: string;
    givenName?: string | null;
    familyName?: string | null;
    phoneWhatsapp?: string | null;
    addressLine?: string | null;
    monthlySalaryNaira?: number | null;
  },
): Promise<{
  invitationId: string;
  accountId: string;
  staffProfileId: string | null;
  email: string;
  roleId: string;
  roleLabel: string;
  token: string;
  expiresAt: Date;
  acceptPath: string;
}> {
  await requireAdmin(client, actorId);
  assertInviteRole(input.role);
  const emailNormalized = normalizeEmail(input.email);
  if (!emailNormalized || !emailNormalized.includes('@') || emailNormalized.length > 254) {
    throw new TenantAccessError('INVALID_EMAIL', 'A valid staff email is required');
  }

  const actor = await client.query<{ email_normalized: string }>(
    `SELECT email_normalized FROM school_accounts WHERE id = $1`,
    [actorId],
  );
  if (actor.rows[0] && actor.rows[0].email_normalized === emailNormalized) {
    throw new TenantAccessError('STAFF_INVITE_SELF', 'You cannot invite your own account');
  }

  const recent = await client.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM staff_invitations
     WHERE invited_by = $1 AND created_at > now() - interval '1 hour'`,
    [actorId],
  );
  if (Number(recent.rows[0]?.n ?? 0) >= STAFF_INVITE_MAX_PER_HOUR) {
    throw new TenantAccessError('INVITE_RATE_LIMITED', 'Too many invitations in the last hour');
  }

  const existing = await client.query(`SELECT id, status FROM school_accounts WHERE email_normalized = $1`, [
    emailNormalized,
  ]);
  if (existing.rows[0]) {
    throw new TenantAccessError('EMAIL_IN_USE', 'That email already has an account in this school');
  }

  const givenName = input.givenName?.trim() || null;
  const familyName = input.familyName?.trim() || null;
  let salaryKobo: number | null = null;
  if (input.monthlySalaryNaira != null) {
    const naira = input.monthlySalaryNaira;
    if (!Number.isInteger(naira) || naira < 1 || naira > 100_000_000) {
      throw new TenantAccessError('MONEY_INVALID', 'Monthly salary in naira is out of range');
    }
    salaryKobo = naira * 100;
  }

  const accountId = newId();
  const invitationId = newId();
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + STAFF_INVITE_TTL_MS);
  const passwordHash = await unusablePasswordHash();
  const displayName = displayNameFrom({ givenName, familyName, email: emailNormalized });
  let staffProfileId: string | null = null;

  await client.query('BEGIN');
  try {
    await client.query(
      `INSERT INTO school_accounts (
         id, email_normalized, password_hash, display_name, status, mfa_enabled
       ) VALUES ($1,$2,$3,$4,'invited',false)`,
      [accountId, emailNormalized, passwordHash, displayName],
    );
    await client.query(`INSERT INTO account_roles (account_id, role_id) VALUES ($1,$2)`, [
      accountId,
      input.role,
    ]);
    await client.query(
      `INSERT INTO staff_invitations (
         id, account_id, invited_by, role_id, email_normalized, given_name, family_name,
         monthly_salary_kobo, token_hash, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        invitationId,
        accountId,
        actorId,
        input.role,
        emailNormalized,
        givenName,
        familyName,
        salaryKobo,
        hashToken(token),
        expiresAt.toISOString(),
      ],
    );
    const profileGiven = givenName || displayName.split(' ')[0] || 'Staff';
    const profileFamily =
      familyName ||
      displayName.split(' ').slice(1).join(' ') ||
      STAFF_ROLE_LABELS[input.role] ||
      'Staff';
    const profile = await createStaffProfile(client, actorId, {
      givenName: profileGiven.slice(0, 80),
      familyName: (profileFamily || profileGiven).slice(0, 80),
      accountId,
      jobTitle: STAFF_ROLE_LABELS[input.role] ?? input.role,
      phoneWhatsapp: input.phoneWhatsapp ?? null,
      addressLine: input.addressLine ?? null,
    });
    if (salaryKobo && salaryKobo > 0) {
      await client.query(
        `INSERT INTO staff_pay_items (id, staff_id, kind, code, description, amount_kobo, created_by)
         VALUES ($1,$2,'earning','BASIC','Monthly salary',$3,$4)`,
        [newId(), profile.id, salaryKobo, actorId],
      );
    }
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        newId(),
        actorId,
        'staff.invite',
        'school_account',
        accountId,
        `invited ${emailNormalized} as ${input.role}`,
      ],
    );
    await client.query('COMMIT');
    staffProfileId = profile.id;
  } catch (err) {
    await client.query('ROLLBACK');
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      throw new TenantAccessError('EMAIL_IN_USE', 'That email already has an account in this school');
    }
    throw err;
  }

  return {
    invitationId,
    accountId,
    staffProfileId,
    email: emailNormalized,
    roleId: input.role,
    roleLabel: STAFF_ROLE_LABELS[input.role] ?? input.role,
    token,
    expiresAt,
    acceptPath: `/staff/invitations/${encodeURIComponent(token)}`,
  };
}

export async function consumeStaffInviteAndLogin(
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
  const token = String(input.token ?? '').trim();
  if (token.length < 16 || token.length > 128) {
    throw new TenantAccessError('INVITE_INVALID', 'Invalid or expired invite link');
  }
  const tokenHash = hashToken(token);
  const found = await client.query<{
    id: string;
    account_id: string;
    invited_by: string;
    role_id: string;
    email_normalized: string;
    given_name: string | null;
    family_name: string | null;
    monthly_salary_kobo: string | null;
  }>(
    `SELECT id, account_id, invited_by, role_id, email_normalized, given_name, family_name,
            monthly_salary_kobo::text
     FROM staff_invitations
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
    [tokenHash],
  );
  const row = found.rows[0];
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
    await client.query(`UPDATE staff_invitations SET used_at = now() WHERE id = $1`, [row.id]);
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

  const existingProfile = await staffProfileForAccount(client, acc.id);
  const salary = row.monthly_salary_kobo ? Number(row.monthly_salary_kobo) : 0;
  if (!existingProfile) {
    const local = row.email_normalized.split('@')[0] ?? 'Staff';
    const given = (row.given_name?.trim() || local).slice(0, 80);
    const family = (row.family_name?.trim() || STAFF_ROLE_LABELS[row.role_id] || 'Staff').slice(0, 80);
    const jobTitle = STAFF_ROLE_LABELS[row.role_id] ?? row.role_id;
    try {
      const profile = await createStaffProfile(client, row.invited_by, {
        givenName: given,
        familyName: family,
        accountId: acc.id,
        jobTitle,
      });
      if (salary > 0) {
        await client.query(
          `INSERT INTO staff_pay_items (id, staff_id, kind, code, description, amount_kobo, created_by)
           VALUES ($1,$2,'earning','BASIC','Monthly salary',$3,$4)`,
          [newId(), profile.id, salary, row.invited_by],
        );
      }
    } catch (err) {
      if (err instanceof TenantAccessError && err.code === 'STAFF_ACCOUNT_LINKED') {
        // Already linked in a race — continue login.
      } else {
        throw err;
      }
    }
  } else if (salary > 0) {
    const existingPay = await client.query(
      `SELECT 1 FROM staff_pay_items WHERE staff_id = $1 AND code = 'BASIC' LIMIT 1`,
      [existingProfile.id],
    );
    if (!existingPay.rowCount) {
      await client.query(
        `INSERT INTO staff_pay_items (id, staff_id, kind, code, description, amount_kobo, created_by)
         VALUES ($1,$2,'earning','BASIC','Monthly salary',$3,$4)`,
        [newId(), existingProfile.id, salary, row.invited_by],
      );
    }
  }

  const session = await issueFullSession(client, {
    accountId: acc.id,
    idleMinutes: input.idleMinutes,
    absoluteHours: input.absoluteHours,
  });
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

export async function listPendingStaffInvitations(client: PoolClient) {
  const rows = await client.query<{
    id: string;
    email_normalized: string;
    invited_by_name: string;
    created_at: Date;
    expires_at: Date;
  }>(
    `SELECT i.id, i.email_normalized, a.display_name AS invited_by_name, i.created_at, i.expires_at
     FROM staff_invitations i
     JOIN school_accounts a ON a.id = i.invited_by
     WHERE i.used_at IS NULL AND i.expires_at > now()
     ORDER BY i.created_at DESC`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    email: String(r.email_normalized),
    invitedBy: String(r.invited_by_name),
    sentAt: new Date(r.created_at).toISOString(),
    expiresAt: new Date(r.expires_at).toISOString(),
  }));
}

export async function cancelStaffInvitation(client: PoolClient, actorId: string, invitationId: string) {
  await requireAdmin(client, actorId);
  const found = await client.query<{ account_id: string }>(
    `SELECT account_id FROM staff_invitations WHERE id = $1 AND used_at IS NULL`,
    [invitationId],
  );
  if (!found.rows[0]) throw new TenantAccessError('INVITE_NOT_FOUND', 'Invitation not found');
  await client.query(`UPDATE staff_invitations SET expires_at = now() WHERE id = $1`, [invitationId]);
  await client.query(
    `UPDATE school_accounts SET status = 'inactive' WHERE id = $1 AND status = 'invited'`,
    [found.rows[0].account_id],
  );
}

export async function renewStaffInvitation(
  client: PoolClient,
  actorId: string,
  invitationId: string,
): Promise<{ acceptPath: string; acceptToken: string; expiresAt: string }> {
  await requireAdmin(client, actorId);
  const found = await client.query(`SELECT id FROM staff_invitations WHERE id = $1 AND used_at IS NULL`, [
    invitationId,
  ]);
  if (!found.rows[0]) throw new TenantAccessError('INVITE_NOT_FOUND', 'Invitation not found');
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + STAFF_INVITE_TTL_MS);
  await client.query(
    `UPDATE staff_invitations SET token_hash = $2, expires_at = $3 WHERE id = $1`,
    [invitationId, hashToken(token), expiresAt.toISOString()],
  );
  return {
    acceptToken: token,
    acceptPath: `/staff/invitations/${encodeURIComponent(token)}`,
    expiresAt: expiresAt.toISOString(),
  };
}
