-- Control-plane MFA (platform administrators only; never school-scoped)

ALTER TABLE platform_accounts
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mfa_enabled_at TIMESTAMPTZ;

ALTER TABLE platform_sessions
  ADD COLUMN IF NOT EXISTS auth_level TEXT NOT NULL DEFAULT 'full',
  ADD COLUMN IF NOT EXISTS absolute_expires_at TIMESTAMPTZ;

UPDATE platform_sessions
SET absolute_expires_at = expires_at
WHERE absolute_expires_at IS NULL;

ALTER TABLE platform_sessions
  ALTER COLUMN absolute_expires_at SET NOT NULL;

ALTER TABLE platform_sessions
  DROP CONSTRAINT IF EXISTS platform_sessions_auth_level_check;

ALTER TABLE platform_sessions
  ADD CONSTRAINT platform_sessions_auth_level_check
  CHECK (auth_level IN ('full', 'enrollment_required'));

CREATE TABLE IF NOT EXISTS platform_mfa_totp (
  account_id UUID PRIMARY KEY REFERENCES platform_accounts(id) ON DELETE CASCADE,
  secret_ciphertext TEXT NOT NULL,
  secret_nonce TEXT NOT NULL,
  status TEXT NOT NULL,
  pending_expires_at TIMESTAMPTZ,
  last_verified_step BIGINT,
  activated_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_mfa_totp_status_check CHECK (status IN ('pending', 'active'))
);

CREATE TABLE IF NOT EXISTS platform_mfa_recovery_codes (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES platform_accounts(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_mfa_recovery_account_idx
  ON platform_mfa_recovery_codes (account_id);

CREATE TABLE IF NOT EXISTS platform_mfa_challenges (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES platform_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_mfa_challenges_account_idx
  ON platform_mfa_challenges (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS platform_mfa_verify_attempts (
  id BIGSERIAL PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES platform_accounts(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  success BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_mfa_verify_purpose_check CHECK (
    purpose IN ('login', 'enroll', 'recovery', 'admin_reset', 'break_glass')
  )
);

CREATE INDEX IF NOT EXISTS platform_mfa_verify_attempts_idx
  ON platform_mfa_verify_attempts (account_id, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS platform_login_attempts (
  id BIGSERIAL PRIMARY KEY,
  email_normalized TEXT NOT NULL,
  success BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_login_attempts_email_idx
  ON platform_login_attempts (email_normalized, created_at DESC);
