ALTER TABLE school_profile
  ADD COLUMN IF NOT EXISTS motto TEXT,
  ADD COLUMN IF NOT EXISTS logo_document_id UUID;

ALTER TABLE staff_profiles
  ADD COLUMN IF NOT EXISTS bvn TEXT;

CREATE TABLE IF NOT EXISTS school_control_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  admission_auto BOOLEAN NOT NULL DEFAULT false,
  admission_mode TEXT NOT NULL DEFAULT 'school',
  admission_format TEXT NOT NULL DEFAULT '{YYYY}/{NNNN}',
  notify_email BOOLEAN NOT NULL DEFAULT true,
  notify_sms BOOLEAN NOT NULL DEFAULT false,
  notify_push BOOLEAN NOT NULL DEFAULT false,
  sms_sender_name TEXT,
  sms_sender_status TEXT NOT NULL DEFAULT 'none',
  admissions_online BOOLEAN NOT NULL DEFAULT false,
  admissions_intro TEXT NOT NULL DEFAULT '',
  admissions_notify_sms BOOLEAN NOT NULL DEFAULT false,
  admissions_copy_email TEXT,
  admissions_offer_letter TEXT NOT NULL DEFAULT '',
  admissions_open_grade_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  admissions_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  extra_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  extra_documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  principal_account_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  head_teacher_account_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  inbox_officer_account_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  admissions_officer_account_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES school_accounts(id),
  CONSTRAINT school_control_admission_mode_check CHECK (admission_mode IN ('school', 'class', 'random')),
  CONSTRAINT school_control_sms_sender_status_check CHECK (sms_sender_status IN ('none', 'requested')),
  CONSTRAINT school_control_admission_format_check CHECK (length(trim(admission_format)) > 0 AND length(admission_format) <= 80),
  CONSTRAINT school_control_push_off_check CHECK (notify_push = false)
);

INSERT INTO school_control_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
