-- ADM-01 / STD-01: applications, students, guardians, enrolments (tenant-local).
-- Temporary identifier default APP-{year}-{seq} / STU-{year}-{seq} is school-local
-- engineering default, not the unapproved screenshot {YYYY}/{NNNN} format.
-- No BVN or document uploads in this migration.

CREATE TABLE IF NOT EXISTS identifier_sequences (
  kind TEXT NOT NULL,
  year_key TEXT NOT NULL,
  next_value INT NOT NULL,
  PRIMARY KEY (kind, year_key),
  CONSTRAINT identifier_sequences_kind_check CHECK (kind IN ('application', 'student')),
  CONSTRAINT identifier_sequences_next_check CHECK (next_value >= 1)
);

CREATE TABLE IF NOT EXISTS guardians (
  id UUID PRIMARY KEY,
  given_name TEXT NOT NULL,
  family_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  verification_state TEXT NOT NULL DEFAULT 'unverified',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT guardians_names_check CHECK (
    length(trim(given_name)) > 0 AND length(trim(family_name)) > 0
  ),
  CONSTRAINT guardians_verification_check CHECK (verification_state IN ('unverified', 'verified'))
);

CREATE UNIQUE INDEX IF NOT EXISTS guardians_email_uidx
  ON guardians (lower(email))
  WHERE email IS NOT NULL AND length(trim(email)) > 0;

CREATE TABLE IF NOT EXISTS admission_applications (
  id UUID PRIMARY KEY,
  application_number TEXT NOT NULL,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id),
  intended_grade_level_id UUID REFERENCES grade_levels(id),
  given_name TEXT NOT NULL,
  family_name TEXT NOT NULL,
  preferred_name TEXT,
  date_of_birth DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  decision_reason TEXT,
  decided_at TIMESTAMPTZ,
  decided_by UUID REFERENCES school_accounts(id),
  student_id UUID,
  guardian_id UUID REFERENCES guardians(id),
  guardian_relationship TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT admission_status_check CHECK (
    status IN (
      'received',
      'under_review',
      'offered',
      'accepted',
      'rejected',
      'withdrawn',
      'enrolled'
    )
  ),
  CONSTRAINT admission_names_check CHECK (
    length(trim(given_name)) > 0 AND length(trim(family_name)) > 0
  ),
  CONSTRAINT admission_relationship_check CHECK (
    guardian_relationship IS NULL
    OR guardian_relationship IN ('parent', 'mother', 'father', 'guardian', 'other')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS admission_applications_number_uidx
  ON admission_applications (application_number);
CREATE UNIQUE INDEX IF NOT EXISTS admission_applications_dup_uidx
  ON admission_applications (academic_year_id, lower(given_name), lower(family_name), date_of_birth)
  WHERE status NOT IN ('rejected', 'withdrawn');
CREATE INDEX IF NOT EXISTS admission_applications_status_idx ON admission_applications (status);
CREATE INDEX IF NOT EXISTS admission_applications_year_idx ON admission_applications (academic_year_id);

CREATE TABLE IF NOT EXISTS student_profiles (
  id UUID PRIMARY KEY,
  admission_number TEXT NOT NULL,
  given_name TEXT NOT NULL,
  family_name TEXT NOT NULL,
  preferred_name TEXT,
  date_of_birth DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  source_application_id UUID REFERENCES admission_applications(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT student_status_check CHECK (status IN ('active', 'withdrawn', 'inactive')),
  CONSTRAINT student_names_check CHECK (
    length(trim(given_name)) > 0 AND length(trim(family_name)) > 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS student_profiles_admission_number_uidx
  ON student_profiles (admission_number);
CREATE UNIQUE INDEX IF NOT EXISTS student_profiles_source_app_uidx
  ON student_profiles (source_application_id)
  WHERE source_application_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS student_profiles_name_idx
  ON student_profiles (lower(family_name), lower(given_name));

ALTER TABLE admission_applications
  DROP CONSTRAINT IF EXISTS admission_applications_student_fk;
ALTER TABLE admission_applications
  ADD CONSTRAINT admission_applications_student_fk
  FOREIGN KEY (student_id) REFERENCES student_profiles(id);

CREATE TABLE IF NOT EXISTS student_enrolments (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id),
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'enrolled',
  started_on DATE NOT NULL DEFAULT CURRENT_DATE,
  ended_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT enrolment_status_check CHECK (status IN ('enrolled', 'withdrawn', 'transferred'))
);

CREATE UNIQUE INDEX IF NOT EXISTS student_enrolments_one_active_year_uidx
  ON student_enrolments (student_id, academic_year_id)
  WHERE status = 'enrolled';

CREATE TABLE IF NOT EXISTS student_guardian_links (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  guardian_id UUID NOT NULL REFERENCES guardians(id) ON DELETE RESTRICT,
  relationship TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT sgl_relationship_check CHECK (
    relationship IN ('parent', 'mother', 'father', 'guardian', 'other')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS student_guardian_links_uidx
  ON student_guardian_links (student_id, guardian_id);
