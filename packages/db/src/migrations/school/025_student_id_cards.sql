-- STD-02 school-local pupil ID card issuance ledger (Target A).
-- Card face uses admission number; this table records issuance per academic year only.
-- Not a print-shop integration or government ID claim.

CREATE TABLE IF NOT EXISTS student_id_cards (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'issued',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  issued_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT student_id_cards_status_check CHECK (status IN ('issued'))
);

CREATE UNIQUE INDEX IF NOT EXISTS student_id_cards_student_year_uidx
  ON student_id_cards (student_id, academic_year_id);

CREATE INDEX IF NOT EXISTS student_id_cards_year_idx
  ON student_id_cards (academic_year_id);
