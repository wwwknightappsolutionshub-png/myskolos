-- School-local MFA (TOTP + recovery codes). Secrets encrypted at rest; recovery codes hashed.

ALTER TABLE school_accounts
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE school_accounts
  ADD COLUMN IF NOT EXISTS mfa_enabled_at TIMESTAMPTZ;

ALTER TABLE school_sessions
  ADD COLUMN IF NOT EXISTS auth_level TEXT NOT NULL DEFAULT 'full';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'school_sessions_auth_level_check'
  ) THEN
    ALTER TABLE school_sessions
      ADD CONSTRAINT school_sessions_auth_level_check
      CHECK (auth_level IN ('full', 'enrollment_required'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS account_mfa_totp (
  account_id UUID PRIMARY KEY REFERENCES school_accounts(id) ON DELETE CASCADE,
  secret_ciphertext TEXT NOT NULL,
  secret_nonce TEXT NOT NULL,
  status TEXT NOT NULL,
  pending_expires_at TIMESTAMPTZ,
  last_verified_step BIGINT,
  issuer_label TEXT NOT NULL DEFAULT 'MySkolOS',
  activated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT account_mfa_totp_status_check CHECK (status IN ('pending', 'active'))
);

CREATE TABLE IF NOT EXISTS account_mfa_recovery_codes (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS account_mfa_recovery_codes_account_idx
  ON account_mfa_recovery_codes (account_id)
  WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS mfa_challenges (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mfa_challenges_account_idx
  ON mfa_challenges (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS mfa_verify_attempts (
  id BIGSERIAL PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  success BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mfa_verify_attempts_purpose_check
    CHECK (purpose IN ('login', 'enroll', 'recovery', 'admin_reset'))
);

CREATE INDEX IF NOT EXISTS mfa_verify_attempts_account_time_idx
  ON mfa_verify_attempts (account_id, created_at DESC);
