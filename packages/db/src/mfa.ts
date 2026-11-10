import { randomBytes, randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import { Secret, TOTP } from 'otpauth';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { hashToken } from './provisioning.js';
import { hashPassword, verifyPassword } from './password.js';
import { openSecret, sealSecret } from './crypto-secret.js';
import { revokePushDevicesForAccount } from './push.js';

const TOTP_DIGITS = 6;
const TOTP_PERIOD = 30;
const TOTP_WINDOW = 1;
const PENDING_TTL_MINUTES = 15;
const CHALLENGE_TTL_MINUTES = 5;
const RECOVERY_CODE_COUNT = 10;
const MFA_MAX_FAILURES = 8;
const MFA_WINDOW_MINUTES = 15;
const ISSUER = 'MySkolOS';

export interface MfaAccountState {
  accountId: string;
  emailNormalized: string;
  displayName: string;
  mfaEnabled: boolean;
}

export interface EnrollmentStartResult {
  otpauthUri: string;
  secretBase32: string;
  pendingExpiresAt: Date;
}

export interface EnrollmentConfirmResult {
  recoveryCodes: string[];
}

export interface ChallengeIssueResult {
  token: string;
  expiresAt: Date;
  accountId: string;
}

function normalizeOtp(raw: string): string {
  return raw.replace(/\s+/g, '').trim();
}

function assertOtpFormat(code: string): string {
  const normalized = normalizeOtp(code);
  if (!/^\d{6}$/.test(normalized)) {
    throw new TenantAccessError('MFA_CODE_INVALID', 'Invalid verification code');
  }
  return normalized;
}

function totpForSecret(secretBase32: string): TOTP {
  return new TOTP({
    issuer: ISSUER,
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD,
    secret: Secret.fromBase32(secretBase32),
  });
}

function currentStep(atMs = Date.now()): number {
  return Math.floor(atMs / 1000 / TOTP_PERIOD);
}

async function recordAttempt(
  client: PoolClient,
  accountId: string,
  purpose: 'login' | 'enroll' | 'recovery' | 'admin_reset',
  success: boolean,
): Promise<void> {
  await client.query(
    `INSERT INTO mfa_verify_attempts (account_id, purpose, success) VALUES ($1,$2,$3)`,
    [accountId, purpose, success],
  );
}

async function assertMfaNotRateLimited(
  client: PoolClient,
  accountId: string,
  purpose: 'login' | 'enroll' | 'recovery' | 'admin_reset',
): Promise<void> {
  const result = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM mfa_verify_attempts
     WHERE account_id = $1 AND purpose = $2 AND success = false
       AND created_at > now() - ($3 || ' minutes')::interval`,
    [accountId, purpose, String(MFA_WINDOW_MINUTES)],
  );
  if (Number(result.rows[0]?.c ?? 0) >= MFA_MAX_FAILURES) {
    throw new TenantAccessError('MFA_RATE_LIMITED', 'Too many failed MFA attempts');
  }
}

function generateRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[randomInt(alphabet.length)];
    if (i === 3) out += '-';
  }
  return out;
}

async function replaceRecoveryCodes(client: PoolClient, accountId: string): Promise<string[]> {
  await client.query(`DELETE FROM account_mfa_recovery_codes WHERE account_id = $1`, [accountId]);
  const codes: string[] = [];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    const code = generateRecoveryCode();
    codes.push(code);
    await client.query(
      `INSERT INTO account_mfa_recovery_codes (id, account_id, code_hash) VALUES ($1,$2,$3)`,
      [newId(), accountId, await hashPassword(code)],
    );
  }
  return codes;
}

async function writeAudit(
  client: PoolClient,
  actorAccountId: string | null,
  action: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,'mfa',$4,$5)`,
    [newId(), actorAccountId, action, entityId, summary],
  );
}

export async function getMfaAccountState(
  client: PoolClient,
  accountId: string,
): Promise<MfaAccountState | null> {
  const result = await client.query<{
    id: string;
    email_normalized: string;
    display_name: string;
    mfa_enabled: boolean;
    status: string;
  }>(
    `SELECT id, email_normalized, display_name, mfa_enabled, status
     FROM school_accounts WHERE id = $1`,
    [accountId],
  );
  const row = result.rows[0];
  if (!row || row.status !== 'active') return null;
  return {
    accountId: row.id,
    emailNormalized: row.email_normalized,
    displayName: row.display_name,
    mfaEnabled: row.mfa_enabled,
  };
}

export async function startMfaEnrollment(
  client: PoolClient,
  input: {
    accountId: string;
    encryptionKey: string;
    accountLabel: string;
  },
): Promise<EnrollmentStartResult> {
  const state = await getMfaAccountState(client, input.accountId);
  if (!state) throw new TenantAccessError('ACCOUNT_INVALID', 'Account not found');
  if (state.mfaEnabled) {
    throw new TenantAccessError('MFA_ALREADY_ENABLED', 'MFA is already enabled');
  }

  const secret = new Secret({ size: 20 });
  const secretBase32 = secret.base32;
  const sealed = sealSecret(secretBase32, input.encryptionKey);
  const nonce = sealed.split('$')[1] ?? '';
  const pendingExpiresAt = new Date(Date.now() + PENDING_TTL_MINUTES * 60_000);

  await client.query(
    `INSERT INTO account_mfa_totp (
       account_id, secret_ciphertext, secret_nonce, status, pending_expires_at, updated_at
     ) VALUES ($1,$2,$3,'pending',$4, now())
     ON CONFLICT (account_id) DO UPDATE SET
       secret_ciphertext = EXCLUDED.secret_ciphertext,
       secret_nonce = EXCLUDED.secret_nonce,
       status = 'pending',
       pending_expires_at = EXCLUDED.pending_expires_at,
       last_verified_step = NULL,
       activated_at = NULL,
       updated_at = now()`,
    [input.accountId, sealed, nonce, pendingExpiresAt.toISOString()],
  );

  const totp = new TOTP({
    issuer: ISSUER,
    label: input.accountLabel,
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD,
    secret,
  });

  await writeAudit(
    client,
    input.accountId,
    'mfa.enroll.start',
    input.accountId,
    'TOTP enrollment started',
  );

  return {
    otpauthUri: totp.toString(),
    secretBase32,
    pendingExpiresAt,
  };
}

function verifyTotpAgainstSecret(
  secretBase32: string,
  code: string,
  opts?: { rejectStepsAtOrBelow?: number | null },
): { ok: true; step: number } | { ok: false } {
  const totp = totpForSecret(secretBase32);
  const delta = totp.validate({ token: code, window: TOTP_WINDOW });
  if (delta === null) return { ok: false };
  const step = currentStep() + delta;
  // Enrollment confirm may reject reuse of a step already proven during the same pending secret.
  // Login challenges rely on single-use challenge tokens for replay protection so a user can
  // sign in twice within the same 30s authenticator window after logout.
  if (opts?.rejectStepsAtOrBelow != null && step <= opts.rejectStepsAtOrBelow) {
    return { ok: false };
  }
  return { ok: true, step };
}

export async function confirmMfaEnrollment(
  client: PoolClient,
  input: {
    accountId: string;
    code: string;
    encryptionKey: string;
  },
): Promise<EnrollmentConfirmResult> {
  await assertMfaNotRateLimited(client, input.accountId, 'enroll');
  const code = assertOtpFormat(input.code);

  await client.query('BEGIN');
  try {
    const row = await client.query<{
      secret_ciphertext: string;
      status: string;
      pending_expires_at: Date | null;
      last_verified_step: string | null;
    }>(
      `SELECT secret_ciphertext, status, pending_expires_at, last_verified_step
       FROM account_mfa_totp WHERE account_id = $1 FOR UPDATE`,
      [input.accountId],
    );
    const pending = row.rows[0];
    if (!pending || pending.status !== 'pending') {
      throw new TenantAccessError('MFA_ENROLL_NOT_PENDING', 'No pending MFA enrollment');
    }
    if (
      !pending.pending_expires_at ||
      new Date(pending.pending_expires_at).getTime() < Date.now()
    ) {
      throw new TenantAccessError('MFA_ENROLL_EXPIRED', 'Enrollment expired; start again');
    }

    let secretBase32: string;
    try {
      secretBase32 = openSecret(pending.secret_ciphertext, input.encryptionKey);
    } catch {
      throw new TenantAccessError('MFA_CONFIG_INVALID', 'Encryption configuration invalid');
    }

    const lastStep = pending.last_verified_step != null ? Number(pending.last_verified_step) : null;
    const verified = verifyTotpAgainstSecret(secretBase32, code, {
      rejectStepsAtOrBelow: lastStep,
    });
    if (!verified.ok) {
      throw new TenantAccessError('MFA_CODE_INVALID', 'Invalid verification code');
    }

    const recoveryCodes = await replaceRecoveryCodes(client, input.accountId);
    await client.query(
      `UPDATE account_mfa_totp
       SET status = 'active',
           pending_expires_at = NULL,
           last_verified_step = $2,
           activated_at = now(),
           updated_at = now()
       WHERE account_id = $1`,
      [input.accountId, verified.step],
    );
    await client.query(
      `UPDATE school_accounts SET mfa_enabled = true, mfa_enabled_at = now() WHERE id = $1`,
      [input.accountId],
    );
    await client.query(
      `UPDATE school_sessions SET revoked_at = now()
       WHERE account_id = $1 AND revoked_at IS NULL`,
      [input.accountId],
    );
    await writeAudit(
      client,
      input.accountId,
      'mfa.enroll.confirm',
      input.accountId,
      'TOTP MFA activated; sessions revoked',
    );
    await client.query('COMMIT');
    await recordAttempt(client, input.accountId, 'enroll', true);
    return { recoveryCodes };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError && err.code !== 'MFA_CONFIG_INVALID') {
      await recordAttempt(client, input.accountId, 'enroll', false);
    }
    throw err;
  }
}

export async function createMfaChallenge(
  client: PoolClient,
  accountId: string,
): Promise<ChallengeIssueResult> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MINUTES * 60_000);
  await client.query(
    `INSERT INTO mfa_challenges (id, account_id, token_hash, expires_at)
     VALUES ($1,$2,$3,$4)`,
    [newId(), accountId, hashToken(token), expiresAt.toISOString()],
  );
  return { token, expiresAt, accountId };
}

async function loadOpenChallenge(
  client: PoolClient,
  challengeToken: string,
): Promise<{ id: string; accountId: string }> {
  const result = await client.query<{ id: string; account_id: string }>(
    `SELECT id, account_id FROM mfa_challenges
     WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now()`,
    [hashToken(challengeToken)],
  );
  const row = result.rows[0];
  if (!row) {
    throw new TenantAccessError('MFA_CHALLENGE_INVALID', 'Invalid or expired MFA challenge');
  }
  return { id: row.id, accountId: row.account_id };
}

export async function verifyMfaChallengeTotp(
  client: PoolClient,
  input: {
    challengeToken: string;
    code: string;
    encryptionKey: string;
  },
): Promise<{ accountId: string }> {
  const challenge = await loadOpenChallenge(client, input.challengeToken);
  await assertMfaNotRateLimited(client, challenge.accountId, 'login');
  const code = assertOtpFormat(input.code);

  await client.query('BEGIN');
  try {
    const totpRow = await client.query<{
      secret_ciphertext: string;
      status: string;
      last_verified_step: string | null;
    }>(
      `SELECT secret_ciphertext, status, last_verified_step
       FROM account_mfa_totp WHERE account_id = $1 FOR UPDATE`,
      [challenge.accountId],
    );
    const factor = totpRow.rows[0];
    if (!factor || factor.status !== 'active') {
      throw new TenantAccessError('MFA_NOT_ENABLED', 'MFA is not enabled');
    }

    let secretBase32: string;
    try {
      secretBase32 = openSecret(factor.secret_ciphertext, input.encryptionKey);
    } catch {
      throw new TenantAccessError('MFA_CONFIG_INVALID', 'Encryption configuration invalid');
    }

    // Consume challenge first so concurrent requests cannot reuse it (replay protection).
    const consumed = await client.query(
      `UPDATE mfa_challenges SET consumed_at = now()
       WHERE id = $1 AND consumed_at IS NULL RETURNING id`,
      [challenge.id],
    );
    if ((consumed.rowCount ?? 0) === 0) {
      throw new TenantAccessError('MFA_CHALLENGE_INVALID', 'Invalid or expired MFA challenge');
    }

    const verified = verifyTotpAgainstSecret(secretBase32, code);
    if (!verified.ok) {
      throw new TenantAccessError('MFA_CODE_INVALID', 'Invalid verification code');
    }

    await client.query(
      `UPDATE account_mfa_totp SET last_verified_step = $2, updated_at = now() WHERE account_id = $1`,
      [challenge.accountId, verified.step],
    );
    await writeAudit(
      client,
      challenge.accountId,
      'mfa.challenge.totp',
      challenge.accountId,
      'MFA challenge satisfied with TOTP',
    );
    await client.query('COMMIT');
    await recordAttempt(client, challenge.accountId, 'login', true);
    return { accountId: challenge.accountId };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError && err.code !== 'MFA_CONFIG_INVALID') {
      await recordAttempt(client, challenge.accountId, 'login', false);
    }
    throw err;
  }
}

export async function verifyMfaChallengeRecovery(
  client: PoolClient,
  input: { challengeToken: string; recoveryCode: string },
): Promise<{ accountId: string }> {
  const challenge = await loadOpenChallenge(client, input.challengeToken);
  await assertMfaNotRateLimited(client, challenge.accountId, 'recovery');
  const code = normalizeOtp(input.recoveryCode).toUpperCase();
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
    await recordAttempt(client, challenge.accountId, 'recovery', false);
    throw new TenantAccessError('MFA_RECOVERY_INVALID', 'Invalid recovery code');
  }

  await client.query('BEGIN');
  try {
    const codes = await client.query<{ id: string; code_hash: string }>(
      `SELECT id, code_hash FROM account_mfa_recovery_codes
       WHERE account_id = $1 AND used_at IS NULL
       FOR UPDATE`,
      [challenge.accountId],
    );

    let matchedId: string | null = null;
    for (const row of codes.rows) {
      if (await verifyPassword(row.code_hash, code)) {
        matchedId = row.id;
        break;
      }
    }
    if (!matchedId) {
      throw new TenantAccessError('MFA_RECOVERY_INVALID', 'Invalid recovery code');
    }

    const used = await client.query(
      `UPDATE account_mfa_recovery_codes SET used_at = now()
       WHERE id = $1 AND used_at IS NULL RETURNING id`,
      [matchedId],
    );
    if ((used.rowCount ?? 0) === 0) {
      throw new TenantAccessError('MFA_RECOVERY_INVALID', 'Invalid recovery code');
    }

    const consumed = await client.query(
      `UPDATE mfa_challenges SET consumed_at = now()
       WHERE id = $1 AND consumed_at IS NULL RETURNING id`,
      [challenge.id],
    );
    if ((consumed.rowCount ?? 0) === 0) {
      throw new TenantAccessError('MFA_CHALLENGE_INVALID', 'Invalid or expired MFA challenge');
    }

    await writeAudit(
      client,
      challenge.accountId,
      'mfa.challenge.recovery',
      challenge.accountId,
      'MFA challenge satisfied with recovery code',
    );
    await client.query('COMMIT');
    await recordAttempt(client, challenge.accountId, 'recovery', true);
    return { accountId: challenge.accountId };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) {
      await recordAttempt(client, challenge.accountId, 'recovery', false);
    }
    throw err;
  }
}

/**
 * School admin reset of another account's MFA (same tenant). Least-privilege:
 * requires actor school_admin; does not invent break-glass bypass.
 */
export async function adminResetMfa(
  client: PoolClient,
  input: {
    actorAccountId: string;
    targetAccountId: string;
    actorIsSchoolAdmin: boolean;
  },
): Promise<void> {
  if (!input.actorIsSchoolAdmin) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
  if (input.actorAccountId === input.targetAccountId) {
    throw new TenantAccessError('MFA_RESET_SELF_DENIED', 'Use recovery codes to regain access');
  }
  await assertMfaNotRateLimited(client, input.actorAccountId, 'admin_reset');

  const target = await getMfaAccountState(client, input.targetAccountId);
  if (!target) throw new TenantAccessError('ACCOUNT_INVALID', 'Target account not found');

  await client.query(`DELETE FROM account_mfa_recovery_codes WHERE account_id = $1`, [
    input.targetAccountId,
  ]);
  await client.query(`DELETE FROM account_mfa_totp WHERE account_id = $1`, [input.targetAccountId]);
  await client.query(
    `UPDATE school_accounts SET mfa_enabled = false, mfa_enabled_at = NULL WHERE id = $1`,
    [input.targetAccountId],
  );
  await client.query(
    `UPDATE mfa_challenges SET consumed_at = now()
     WHERE account_id = $1 AND consumed_at IS NULL`,
    [input.targetAccountId],
  );
  await client.query(
    `UPDATE school_sessions SET revoked_at = now()
     WHERE account_id = $1 AND revoked_at IS NULL`,
    [input.targetAccountId],
  );
  await revokePushDevicesForAccount(client, input.targetAccountId);
  await recordAttempt(client, input.actorAccountId, 'admin_reset', true);
  await writeAudit(
    client,
    input.actorAccountId,
    'mfa.admin.reset',
    input.targetAccountId,
    'Administrator reset MFA factors and revoked sessions',
  );
}

/** Test/provision helper: activate MFA with a known secret. Never exposed via HTTP. */
export async function activateMfaForTests(
  client: PoolClient,
  input: { accountId: string; encryptionKey: string; emailLabel: string },
): Promise<{ secretBase32: string; recoveryCodes: string[] }> {
  const secret = new Secret({ size: 20 });
  const secretBase32 = secret.base32;
  const sealed = sealSecret(secretBase32, input.encryptionKey);
  const nonce = sealed.split('$')[1] ?? '';
  await client.query(
    `INSERT INTO account_mfa_totp (
       account_id, secret_ciphertext, secret_nonce, status, activated_at, updated_at
     ) VALUES ($1,$2,$3,'active', now(), now())
     ON CONFLICT (account_id) DO UPDATE SET
       secret_ciphertext = EXCLUDED.secret_ciphertext,
       secret_nonce = EXCLUDED.secret_nonce,
       status = 'active',
       pending_expires_at = NULL,
       last_verified_step = NULL,
       activated_at = now(),
       updated_at = now()`,
    [input.accountId, sealed, nonce],
  );
  await client.query(
    `UPDATE school_accounts SET mfa_enabled = true, mfa_enabled_at = now() WHERE id = $1`,
    [input.accountId],
  );
  const recoveryCodes = await replaceRecoveryCodes(client, input.accountId);
  return { secretBase32, recoveryCodes };
}

export function generateTotpCodeForTests(secretBase32: string): string {
  return totpForSecret(secretBase32).generate();
}

export { ISSUER as MFA_ISSUER, TOTP_PERIOD, TOTP_DIGITS };
