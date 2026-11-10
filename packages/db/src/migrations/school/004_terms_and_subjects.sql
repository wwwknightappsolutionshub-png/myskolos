-- SCH-01 / ACA-01: terms, school-local subjects, class-subject offerings.
-- Tenant-local only. No official curriculum/WAEC claims.
-- Historical offerings are preserved: subjects are not hard-deleted;
-- class_groups / subjects FKs use RESTRICT.

CREATE TABLE IF NOT EXISTS academic_terms (
  id UUID PRIMARY KEY,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id),
  name TEXT NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  sequence_no INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  is_current BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT academic_terms_dates_check CHECK (ends_on >= starts_on),
  CONSTRAINT academic_terms_status_check CHECK (status IN ('draft', 'active', 'closed')),
  CONSTRAINT academic_terms_sequence_check CHECK (sequence_no > 0),
  CONSTRAINT academic_terms_name_nonempty CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS academic_terms_year_name_uidx
  ON academic_terms (academic_year_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS academic_terms_year_sequence_uidx
  ON academic_terms (academic_year_id, sequence_no);
CREATE UNIQUE INDEX IF NOT EXISTS academic_terms_year_one_current_uidx
  ON academic_terms (academic_year_id)
  WHERE is_current = true;

CREATE TABLE IF NOT EXISTS subjects (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  subject_group TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT subjects_code_nonempty CHECK (length(trim(code)) > 0),
  CONSTRAINT subjects_name_nonempty CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS subjects_code_uidx ON subjects (lower(code));

-- Offering list: which subjects a class runs in its academic year.
-- Not a teaching assignment and not an official curriculum mapping.
CREATE TABLE IF NOT EXISTS class_subject_offerings (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS class_subject_offerings_class_subject_uidx
  ON class_subject_offerings (class_group_id, subject_id);
CREATE INDEX IF NOT EXISTS class_subject_offerings_year_idx
  ON class_subject_offerings (academic_year_id);
