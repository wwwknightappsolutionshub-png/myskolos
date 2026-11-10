-- Login lockout: after repeated failures, account stays locked until password reset.
ALTER TABLE school_accounts
  ADD COLUMN IF NOT EXISTS login_locked_at TIMESTAMPTZ;
