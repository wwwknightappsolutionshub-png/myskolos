-- Owner invite bootstrap (platform-provisioned school admin sets password via link)

ALTER TABLE school_accounts
  ADD COLUMN IF NOT EXISTS phone_e164 TEXT;

CREATE TABLE IF NOT EXISTS owner_invite_tokens (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS owner_invite_tokens_account_idx
  ON owner_invite_tokens (account_id);