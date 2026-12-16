-- Per-account campus workspace scope for multi-branch schools (same tenant DB).

ALTER TABLE school_accounts
  ADD COLUMN IF NOT EXISTS workspace_campus_id UUID REFERENCES campuses(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS school_accounts_workspace_campus_idx
  ON school_accounts (workspace_campus_id)
  WHERE workspace_campus_id IS NOT NULL;