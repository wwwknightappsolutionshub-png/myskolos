-- Platform-wide transactional email settings (password reset, etc.).
-- Provider-neutral: mode disabled | outbox | smtp. Do not hard-code a commercial ESP.

CREATE TABLE IF NOT EXISTS platform_email_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  mode TEXT NOT NULL DEFAULT 'disabled',
  from_address TEXT,
  smtp_host TEXT,
  smtp_port INT,
  smtp_user TEXT,
  smtp_password_secret_ref TEXT,
  smtp_secure BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  CONSTRAINT platform_email_settings_mode_check CHECK (
    mode IN ('disabled', 'outbox', 'smtp')
  )
);

INSERT INTO platform_email_settings (id, mode)
VALUES (1, 'disabled')
ON CONFLICT (id) DO NOTHING;
