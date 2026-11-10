-- Passwordless sign-in tokens (consume still requires MFA challenge / enrollment).
CREATE TABLE IF NOT EXISTS magic_link_tokens (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS magic_link_tokens_account_idx
  ON magic_link_tokens (account_id, created_at DESC);
