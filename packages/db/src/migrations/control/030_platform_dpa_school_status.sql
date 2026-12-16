-- Per-school DPA follow-up. Operational only — not acceptance, counsel, or NDPA certification.

CREATE TABLE IF NOT EXISTS platform_dpa_school_status (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  follow_up TEXT NOT NULL DEFAULT 'not_started',
  note TEXT NOT NULL DEFAULT '',
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_dpa_follow_up_check CHECK (
    follow_up IN ('not_started', 'copy_requested', 'copy_sent', 'blocked')
  ),
  CONSTRAINT platform_dpa_note_check CHECK (length(note) <= 500)
);
