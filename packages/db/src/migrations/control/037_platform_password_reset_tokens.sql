-- One-time platform administrator password reset tokens (control plane only).
CREATE TABLE IF NOT EXISTS platform_password_reset_tokens (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES platform_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_password_reset_tokens_account_idx
  ON platform_password_reset_tokens (account_id);