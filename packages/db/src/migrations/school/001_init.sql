-- School-local schema (one database per school)

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS school_accounts (
  id UUID PRIMARY KEY,
  email_normalized TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (email_normalized),
  CONSTRAINT school_accounts_status_check CHECK (status IN ('active', 'suspended', 'invited'))
);

CREATE TABLE IF NOT EXISTS school_sessions (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  absolute_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS account_roles (
  account_id UUID NOT NULL REFERENCES school_accounts(id),
  role_id TEXT NOT NULL REFERENCES roles(id),
  PRIMARY KEY (account_id, role_id)
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGSERIAL PRIMARY KEY,
  email_normalized TEXT NOT NULL,
  success BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS login_attempts_email_time_idx
  ON login_attempts (email_normalized, created_at DESC);

INSERT INTO roles (id, description) VALUES
  ('school_admin', 'School administrator'),
  ('teacher', 'Teacher'),
  ('parent', 'Parent/guardian'),
  ('student', 'Student')
ON CONFLICT DO NOTHING;
