/**
 * Control-plane TOTP MFA for platform administrators.
 * Separate tables from school MFA; never authenticates school accounts.
 */
import { randomBytes, randomInt } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { Secret, TOTP } from 'otpauth';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { hashToken } from './provisioning.js';
import { hashPassword, verifyPassword } from './password.js';
import { openSecret, sealSecret } from './crypto-secret.js';
import { MFA_ISSUER, TOTP_DIGITS, TOTP_PERIOD, generateTotpCodeForTests } from './mfa.js';

const TOTP_WINDOW = 1;
const PENDING_TTL_MINUTES = 15;
const CHALLENGE_TTL_MINUTES = 5;
const RECOVERY_CODE_COUNT = 10;
const MFA_MAX_FAILURES = 8;
const MFA_WINDOW_MINUTES = 15;
const PLATFORM_ISSUER = `${MFA_ISSUER} Platform`;

export type ControlClient = Pool | PoolClient;

async function query<T extends Record<string, unknown>>(
  client: ControlClient,
  sql: string,
  params: unknown[] = [],
) {
  return client.query<T>(sql, params);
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
    issuer: PLATFORM_ISSUER,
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
  client: ControlClient,
  accountId: string,
  purpose: 'login' | 'enroll' | 'recovery' | 'admin_reset' | 'break_glass',
  success: boolean,
): Promise<void> {
  await query(
    client,
    `INSERT INTO platform_mfa_verify_attempts (account_id, purpose, success) VALUES ($1,$2,$3)`,
    [accountId, purpose, success],
  );
}

async function assertMfaNotRateLimited(
  client: ControlClient,
  accountId: string,
  purpose: 'login' | 'enroll' | 'recovery' | 'admin_reset' | 'break_glass',
): Promise<void> {
  const result = await query<{ c: string }>(
    client,
    `SELECT count(*)::text AS c FROM platform_mfa_verify_attempts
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

async function replaceRecoveryCodes(client: ControlClient, accountId: string): Promise<string[]> {
  await query(client, `DELETE FROM platform_mfa_recovery_codes WHERE account_id = $1`, [accountId]);
  const codes: string[] = [];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    const code = generateRecoveryCode();
    codes.push(code);
    await query(
      client,
      `INSERT INTO platform_mfa_recovery_codes (id, account_id, code_hash) VALUES ($1,$2,$3)`,
      [newId(), accountId, await hashPassword(code)],
    );
  }
  return codes;
}

async function writeAudit(
  client: ControlClient,
  actorId: string | null,
  action: string,
  outcome: string,
  meta: Record<string, unknown>,
): Promise<void> {
  await query(
    client,
    `INSERT INTO audit_events (id, actor_type, actor_id, action, outcome, meta)
     VALUES ($1,'platform_account',$2,$3,$4,$5::jsonb)`,
    [newId(), actorId, action, outcome, JSON.stringify(meta)],
  );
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
  if (opts?.rejectStepsAtOrBelow != null && step <= opts.rejectStepsAtOrBelow) {
    return { ok: false };
  }
  return { ok: true, step };
}

export async function startPlatformMfaEnrollment(
  client: ControlClient,
  input: { accountId: string; encryptionKey: string; emailLabel: string },
): Promise<{ otpauthUri: string; secretBase32: string; pendingExpiresAt: Date }> {
  await assertMfaNotRateLimited(client, input.accountId, 'enroll');
  const secret = new Secret({ size: 20 });
  const secretBase32 = secret.base32;
  const sealed = sealSecret(secretBase32, input.encryptionKey);
  const nonce = sealed.split('$')[1] ?? '';
  const pendingExpiresAt = new Date(Date.now() + PENDING_TTL_MINUTES * 60_000);
  await query(
    client,
    `INSERT INTO platform_mfa_totp (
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
  const totp = totpForSecret(secretBase32);
  totp.label = input.emailLabel;
  await writeAudit(client, input.accountId, 'platform.mfa.enroll.start', 'ok', {
    accountId: input.accountId,
  });
  return { otpauthUri: totp.toString(), secretBase32, pendingExpiresAt };
}

export async function confirmPlatformMfaEnrollment(
  client: ControlClient,
  input: { accountId: string; code: string; encryptionKey: string },
): Promise<{ recoveryCodes: string[] }> {
  await assertMfaNotRateLimited(client, input.accountId, 'enroll');
  const code = assertOtpFormat(input.code);
  const row = await query<{
    secret_ciphertext: string;
    status: string;
    pending_expires_at: Date | null;
    last_verified_step: string | null;
  }>(
    client,
    `SELECT secret_ciphertext, status, pending_expires_at, last_verified_step
     FROM platform_mfa_totp WHERE account_id = $1`,
    [input.accountId],
  );
  const pending = row.rows[0];
  if (!pending || pending.status !== 'pending') {
    throw new TenantAccessError('MFA_ENROLL_NOT_PENDING', 'No pending MFA enrollment');
  }
  if (!pending.pending_expires_at || new Date(pending.pending_expires_at).getTime() < Date.now()) {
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
    await recordAttempt(client, input.accountId, 'enroll', false);
    throw new TenantAccessError('MFA_CODE_INVALID', 'Invalid verification code');
  }
  const recoveryCodes = await replaceRecoveryCodes(client, input.accountId);
  await query(
    client,
    `UPDATE platform_mfa_totp
     SET status = 'active', pending_expires_at = NULL, last_verified_step = $2,
         activated_at = now(), updated_at = now()
     WHERE account_id = $1`,
    [input.accountId, verified.step],
  );
  await query(
    client,
    `UPDATE platform_accounts SET mfa_enabled = true, mfa_enabled_at = now() WHERE id = $1`,
    [input.accountId],
  );
  await query(
    client,
    `UPDATE platform_sessions SET revoked_at = now()
     WHERE account_id = $1 AND revoked_at IS NULL`,
    [input.accountId],
  );
  await recordAttempt(client, input.accountId, 'enroll', true);
  await writeAudit(client, input.accountId, 'platform.mfa.enroll.confirm', 'ok', {
    accountId: input.accountId,
  });
  return { recoveryCodes };
}

export async function createPlatformMfaChallenge(
  client: ControlClient,
  accountId: string,
): Promise<{ token: string; expiresAt: Date; accountId: string }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MINUTES * 60_000);
  await query(
    client,
    `INSERT INTO platform_mfa_challenges (id, account_id, token_hash, expires_at)
     VALUES ($1,$2,$3,$4)`,
    [newId(), accountId, hashToken(token), expiresAt.toISOString()],
  );
  return { token, expiresAt, accountId };
}

async function loadOpenChallenge(
  client: ControlClient,
  challengeToken: string,
): Promise<{ id: string; accountId: string }> {
  const result = await query<{ id: string; account_id: string }>(
    client,
    `SELECT id, account_id FROM platform_mfa_challenges
     WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now()`,
    [hashToken(challengeToken)],
  );
  const row = result.rows[0];
  if (!row) {
    throw new TenantAccessError('MFA_CHALLENGE_INVALID', 'Invalid or expired MFA challenge');
  }
  return { id: row.id, accountId: row.account_id };
}

export async function verifyPlatformMfaChallengeTotp(
  client: ControlClient,
  input: { challengeToken: string; code: string; encryptionKey: string },
): Promise<{ accountId: string }> {
  const challenge = await loadOpenChallenge(client, input.challengeToken);
  await assertMfaNotRateLimited(client, challenge.accountId, 'login');
  const code = assertOtpFormat(input.code);

  // Transaction: wrong codes must not burn the challenge (matches school MFA).
  await query(client, 'BEGIN');
  try {
    const totpRow = await query<{ secret_ciphertext: string; status: string }>(
      client,
      `SELECT secret_ciphertext, status FROM platform_mfa_totp WHERE account_id = $1 FOR UPDATE`,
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

    const verified = verifyTotpAgainstSecret(secretBase32, code);
    if (!verified.ok) {
      throw new TenantAccessError('MFA_CODE_INVALID', 'Invalid verification code');
    }

    const consumed = await query(
      client,
      `UPDATE platform_mfa_challenges SET consumed_at = now()
       WHERE id = $1 AND consumed_at IS NULL RETURNING id`,
      [challenge.id],
    );
    if ((consumed.rowCount ?? 0) === 0) {
      throw new TenantAccessError('MFA_CHALLENGE_INVALID', 'Invalid or expired MFA challenge');
    }

    await query(
      client,
      `UPDATE platform_mfa_totp SET last_verified_step = $2, updated_at = now() WHERE account_id = $1`,
      [challenge.accountId, verified.step],
    );
    await writeAudit(client, challenge.accountId, 'platform.mfa.challenge.totp', 'ok', {
      accountId: challenge.accountId,
    });
    await query(client, 'COMMIT');
    await recordAttempt(client, challenge.accountId, 'login', true);
    return { accountId: challenge.accountId };
  } catch (err) {
    await query(client, 'ROLLBACK');
    if (err instanceof TenantAccessError && err.code !== 'MFA_CONFIG_INVALID') {
      await recordAttempt(client, challenge.accountId, 'login', false);
    }
    throw err;
  }
}

export async function verifyPlatformMfaChallengeRecovery(
  client: ControlClient,
  input: { challengeToken: string; recoveryCode: string },
): Promise<{ accountId: string }> {
  const challenge = await loadOpenChallenge(client, input.challengeToken);
  await assertMfaNotRateLimited(client, challenge.accountId, 'recovery');
  const normalized = input.recoveryCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized)) {
    await recordAttempt(client, challenge.accountId, 'recovery', false);
    throw new TenantAccessError('MFA_RECOVERY_INVALID', 'Invalid recovery code');
  }
  const codes = await query<{ id: string; code_hash: string }>(
    client,
    `SELECT id, code_hash FROM platform_mfa_recovery_codes
     WHERE account_id = $1 AND used_at IS NULL`,
    [challenge.accountId],
  );
  let matchedId: string | null = null;
  for (const row of codes.rows) {
    if (await verifyPassword(row.code_hash, normalized)) {
      matchedId = row.id;
      break;
    }
  }
  if (!matchedId) {
    await recordAttempt(client, challenge.accountId, 'recovery', false);
    throw new TenantAccessError('MFA_RECOVERY_INVALID', 'Invalid recovery code');
  }
  const consumedChallenge = await query(
    client,
    `UPDATE platform_mfa_challenges SET consumed_at = now()
     WHERE id = $1 AND consumed_at IS NULL RETURNING id`,
    [challenge.id],
  );
  if ((consumedChallenge.rowCount ?? 0) === 0) {
    throw new TenantAccessError('MFA_CHALLENGE_INVALID', 'Invalid or expired MFA challenge');
  }
  const consumedCode = await query(
    client,
    `UPDATE platform_mfa_recovery_codes SET used_at = now()
     WHERE id = $1 AND used_at IS NULL RETURNING id`,
    [matchedId],
  );
  if ((consumedCode.rowCount ?? 0) === 0) {
    await recordAttempt(client, challenge.accountId, 'recovery', false);
    throw new TenantAccessError('MFA_RECOVERY_INVALID', 'Invalid recovery code');
  }
  await recordAttempt(client, challenge.accountId, 'recovery', true);
  await writeAudit(client, challenge.accountId, 'platform.mfa.challenge.recovery', 'ok', {
    accountId: challenge.accountId,
  });
  return { accountId: challenge.accountId };
}

export async function adminResetPlatformMfa(
  client: ControlClient,
  input: { actorAccountId: string; targetAccountId: string },
): Promise<void> {
  if (input.actorAccountId === input.targetAccountId) {
    throw new TenantAccessError('MFA_RESET_SELF_DENIED', 'Use recovery codes to regain access');
  }
  await assertMfaNotRateLimited(client, input.actorAccountId, 'admin_reset');
  const actor = await query<{ mfa_enabled: boolean; status: string }>(
    client,
    `SELECT mfa_enabled, status FROM platform_accounts WHERE id = $1`,
    [input.actorAccountId],
  );
  if (!actor.rows[0] || actor.rows[0].status !== 'active' || !actor.rows[0].mfa_enabled) {
    throw new TenantAccessError('PLATFORM_MFA_REQUIRED', 'Actor MFA required');
  }
  const target = await query<{ id: string }>(
    client,
    `SELECT id FROM platform_accounts WHERE id = $1`,
    [input.targetAccountId],
  );
  if (!target.rows[0]) throw new TenantAccessError('ACCOUNT_INVALID', 'Target account not found');

  await clearPlatformMfaState(client, input.targetAccountId);
  await recordAttempt(client, input.actorAccountId, 'admin_reset', true);
  await writeAudit(client, input.actorAccountId, 'platform.mfa.admin.reset', 'ok', {
    targetAccountId: input.targetAccountId,
  });
}

/** Local/break-glass reset: requires out-of-band bootstrap secret verification at HTTP layer. */
export async function breakGlassResetPlatformMfa(
  client: ControlClient,
  input: { targetEmail: string; reason: string },
): Promise<{ accountId: string }> {
  const email = input.targetEmail.trim().toLowerCase();
  const target = await query<{ id: string }>(
    client,
    `SELECT id FROM platform_accounts WHERE email_normalized = $1`,
    [email],
  );
  const row = target.rows[0];
  if (!row) throw new TenantAccessError('ACCOUNT_INVALID', 'Target account not found');
  await assertMfaNotRateLimited(client, row.id, 'break_glass');
  await clearPlatformMfaState(client, row.id);
  await recordAttempt(client, row.id, 'break_glass', true);
  await writeAudit(client, null, 'platform.mfa.break_glass.reset', 'ok', {
    targetAccountId: row.id,
    reason: input.reason.slice(0, 200),
  });
  return { accountId: row.id };
}

async function clearPlatformMfaState(client: ControlClient, accountId: string): Promise<void> {
  await query(client, `DELETE FROM platform_mfa_recovery_codes WHERE account_id = $1`, [accountId]);
  await query(client, `DELETE FROM platform_mfa_totp WHERE account_id = $1`, [accountId]);
  await query(
    client,
    `UPDATE platform_accounts SET mfa_enabled = false, mfa_enabled_at = NULL WHERE id = $1`,
    [accountId],
  );
  await query(
    client,
    `UPDATE platform_mfa_challenges SET consumed_at = now()
     WHERE account_id = $1 AND consumed_at IS NULL`,
    [accountId],
  );
  await query(
    client,
    `UPDATE platform_sessions SET revoked_at = now()
     WHERE account_id = $1 AND revoked_at IS NULL`,
    [accountId],
  );
}

export async function activatePlatformMfaForTests(
  client: ControlClient,
  input: { accountId: string; encryptionKey: string; emailLabel: string },
): Promise<{ secretBase32: string; recoveryCodes: string[] }> {
  const secret = new Secret({ size: 20 });
  const secretBase32 = secret.base32;
  const sealed = sealSecret(secretBase32, input.encryptionKey);
  const nonce = sealed.split('$')[1] ?? '';
  await query(
    client,
    `INSERT INTO platform_mfa_totp (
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
  await query(
    client,
    `UPDATE platform_accounts SET mfa_enabled = true, mfa_enabled_at = now() WHERE id = $1`,
    [input.accountId],
  );
  const recoveryCodes = await replaceRecoveryCodes(client, input.accountId);
  return { secretBase32, recoveryCodes };
}

export function generatePlatformTotpCodeForTests(secretBase32: string): string {
  return generateTotpCodeForTests(secretBase32);
}

export { PLATFORM_ISSUER };
