CREATE TABLE IF NOT EXISTS report_card_hidden_subjects (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  scope TEXT NOT NULL,
  academic_term_id UUID REFERENCES academic_terms(id) ON DELETE CASCADE,
  academic_year_id UUID REFERENCES academic_years(id) ON DELETE CASCADE,
  hidden_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  hidden_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT report_card_hidden_subjects_scope_check CHECK (scope IN ('term', 'session', 'until_unhide')),
  CONSTRAINT report_card_hidden_subjects_term_check CHECK (
    (scope = 'term' AND academic_term_id IS NOT NULL AND academic_year_id IS NULL)
    OR (scope = 'session' AND academic_year_id IS NOT NULL AND academic_term_id IS NULL)
    OR (scope = 'until_unhide' AND academic_term_id IS NULL AND academic_year_id IS NULL)
  ),
  CONSTRAINT report_card_hidden_subjects_class_subject_key UNIQUE (class_group_id, subject_id)
);

CREATE INDEX IF NOT EXISTS report_card_hidden_subjects_class_idx
  ON report_card_hidden_subjects (class_group_id);
