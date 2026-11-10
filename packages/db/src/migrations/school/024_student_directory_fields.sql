-- Optional student directory fields for STD-01 school-local profiles.
-- Admission number remains auto-allocated (STU-{year}-NNNN). Photo is a private document id.

ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS gender TEXT,
  ADD COLUMN IF NOT EXISTS contact_email TEXT,
  ADD COLUMN IF NOT EXISTS address_line TEXT,
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS photo_document_id UUID REFERENCES school_documents(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'student_profiles_gender_check'
  ) THEN
    ALTER TABLE student_profiles
      ADD CONSTRAINT student_profiles_gender_check
      CHECK (
        gender IS NULL
        OR gender IN ('female', 'male', 'other', 'unspecified')
      );
  END IF;
END $$;
