-- Staff invites (account + role) vs HR-only staff_profiles.
-- Tokens are stored hashed; plaintext is returned once at create time.

INSERT INTO roles (id, description) VALUES
  ('health_officer', 'School health officer'),
  ('librarian', 'School librarian'),
  ('house_master', 'House master / boarding'),
  ('storekeeper', 'Storekeeper')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS staff_invitations (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  invited_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  role_id TEXT NOT NULL REFERENCES roles(id),
  email_normalized TEXT NOT NULL,
  given_name TEXT,
  family_name TEXT,
  monthly_salary_kobo BIGINT,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_invitations_email_nonempty CHECK (length(trim(email_normalized)) > 0),
  CONSTRAINT staff_invitations_salary_check CHECK (
    monthly_salary_kobo IS NULL OR monthly_salary_kobo > 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_invitations_token_uidx
  ON staff_invitations (token_hash);

CREATE UNIQUE INDEX IF NOT EXISTS staff_invitations_open_email_uidx
  ON staff_invitations (email_normalized)
  WHERE used_at IS NULL;

CREATE INDEX IF NOT EXISTS staff_invitations_account_idx
  ON staff_invitations (account_id);

CREATE INDEX IF NOT EXISTS staff_invitations_actor_created_idx
  ON staff_invitations (invited_by, created_at DESC);
