-- Admin-chosen gradebook sheet layout per class (combined vs per-subject).
-- When absent, stage default applies (KG/Primary combined, JSS–SSS subject).

CREATE TABLE IF NOT EXISTS gradebook_class_prefs (
  class_group_id UUID PRIMARY KEY REFERENCES class_groups (id) ON DELETE CASCADE,
  sheet_mode TEXT NOT NULL,
  updated_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT gradebook_class_prefs_mode_check CHECK (sheet_mode IN ('auto', 'subject', 'combined'))
);
