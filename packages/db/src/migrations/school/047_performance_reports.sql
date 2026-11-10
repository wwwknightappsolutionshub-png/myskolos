-- Reports & Performance: school-local attendance line + export audit.
-- Dashboards read live attendance, enrolment, scores and report cards.

CREATE TABLE IF NOT EXISTS performance_settings (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  attendance_line_percent INT NOT NULL DEFAULT 90,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES school_accounts(id),
  CONSTRAINT performance_settings_line_check
    CHECK (attendance_line_percent >= 1 AND attendance_line_percent <= 100)
);

INSERT INTO performance_settings (id, attendance_line_percent)
VALUES (1, 90)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS performance_export_events (
  id UUID PRIMARY KEY,
  actor_account_id UUID REFERENCES school_accounts(id),
  tab TEXT NOT NULL,
  format TEXT NOT NULL,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  row_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT performance_export_tab_check
    CHECK (tab IN ('recording', 'academic', 'attendance', 'enrolment')),
  CONSTRAINT performance_export_format_check
    CHECK (format IN ('csv', 'excel', 'pdf')),
  CONSTRAINT performance_export_rows_check CHECK (row_count >= 0)
);

CREATE INDEX IF NOT EXISTS performance_export_term_idx
  ON performance_export_events (academic_term_id, created_at DESC);
