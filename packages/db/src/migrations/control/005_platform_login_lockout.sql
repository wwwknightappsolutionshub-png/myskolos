-- Platform login soft lock column (cleared after successful MFA login or by admin process).
ALTER TABLE platform_accounts
  ADD COLUMN IF NOT EXISTS login_locked_at TIMESTAMPTZ;
