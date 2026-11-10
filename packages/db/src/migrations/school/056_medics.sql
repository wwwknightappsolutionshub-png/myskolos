-- Facilities → Medics (structured health profile, behaviour incidents, sickbay documents).

CREATE TABLE IF NOT EXISTS student_health_profiles (
  student_id UUID PRIMARY KEY REFERENCES student_profiles(id) ON DELETE CASCADE,
  blood_group TEXT NOT NULL DEFAULT '',
  genotype TEXT NOT NULL DEFAULT '',
  allergies TEXT NOT NULL DEFAULT '',
  conditions TEXT NOT NULL DEFAULT '',
  medications TEXT NOT NULL DEFAULT '',
  doctor_name TEXT NOT NULL DEFAULT '',
  hospital TEXT NOT NULL DEFAULT '',
  insurance TEXT NOT NULL DEFAULT '',
  emergency_name TEXT NOT NULL DEFAULT '',
  emergency_phone TEXT NOT NULL DEFAULT '',
  notes_staff TEXT NOT NULL DEFAULT '',
  notes_parent TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT student_health_profiles_blood_check CHECK (
    blood_group = '' OR blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')
  ),
  CONSTRAINT student_health_profiles_text_check CHECK (
    length(blood_group) <= 8
    AND length(genotype) <= 40
    AND length(allergies) <= 2000
    AND length(conditions) <= 2000
    AND length(medications) <= 2000
    AND length(doctor_name) <= 160
    AND length(hospital) <= 160
    AND length(insurance) <= 160
    AND length(emergency_name) <= 160
    AND length(emergency_phone) <= 40
    AND length(notes_staff) <= 4000
    AND length(notes_parent) <= 2000
  )
);

CREATE TABLE IF NOT EXISTS behaviour_incidents (
  id UUID PRIMARY KEY,
  happened_on DATE NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT behaviour_incidents_title_check CHECK (length(trim(title)) > 0 AND length(title) <= 160),
  CONSTRAINT behaviour_incidents_body_check CHECK (length(trim(body)) > 0 AND length(body) <= 4000)
);

CREATE INDEX IF NOT EXISTS behaviour_incidents_happened_idx
  ON behaviour_incidents (happened_on DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS behaviour_incident_students (
  incident_id UUID NOT NULL REFERENCES behaviour_incidents(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (incident_id, student_id)
);

CREATE TABLE IF NOT EXISTS behaviour_incident_witnesses (
  incident_id UUID NOT NULL REFERENCES behaviour_incidents(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (incident_id, account_id)
);

ALTER TABLE student_behaviour_records
  ADD COLUMN IF NOT EXISTS incident_id UUID REFERENCES behaviour_incidents(id) ON DELETE SET NULL;

ALTER TABLE student_sickbay_visits
  ADD COLUMN IF NOT EXISTS visited_at TIME,
  ADD COLUMN IF NOT EXISTS share_with_parent BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS document_filename TEXT,
  ADD COLUMN IF NOT EXISTS document_mime TEXT,
  ADD COLUMN IF NOT EXISTS document_bytes INT,
  ADD COLUMN IF NOT EXISTS document_storage_key TEXT,
  ADD COLUMN IF NOT EXISTS document_checksum TEXT;

CREATE INDEX IF NOT EXISTS student_sickbay_visits_day_idx
  ON student_sickbay_visits (visited_on DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS student_discipline_actions_status_idx
  ON student_discipline_actions (status, created_at DESC);
