-- Facilities → Hostels. house_master role already exists.

ALTER TABLE in_app_notifications DROP CONSTRAINT IF EXISTS in_app_notifications_kind_check;
ALTER TABLE in_app_notifications ADD CONSTRAINT in_app_notifications_kind_check
  CHECK (
    kind IN (
      'chat_message',
      'school_broadcast',
      'platform_broadcast',
      'system',
      'transport',
      'hostel'
    )
  );

CREATE TABLE IF NOT EXISTS hostels (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  gender_for TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL DEFAULT 0,
  fee_category_id UUID REFERENCES fee_categories(id) ON DELETE RESTRICT,
  fee_catalog_item_id UUID REFERENCES fee_catalog_items(id) ON DELETE RESTRICT,
  custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT hostels_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 160),
  CONSTRAINT hostels_gender_check CHECK (gender_for IN ('boys', 'girls')),
  CONSTRAINT hostels_amount_check CHECK (amount_kobo >= 0 AND amount_kobo <= 100000000000)
);
CREATE UNIQUE INDEX IF NOT EXISTS hostels_name_uidx ON hostels (lower(name));

CREATE TABLE IF NOT EXISTS hostel_house_masters (
  id UUID PRIMARY KEY,
  hostel_id UUID NOT NULL REFERENCES hostels(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  assigned_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT hostel_house_masters_account_uid UNIQUE (account_id)
);
CREATE INDEX IF NOT EXISTS hostel_house_masters_hostel_idx ON hostel_house_masters (hostel_id);

CREATE TABLE IF NOT EXISTS hostel_rooms (
  id UUID PRIMARY KEY,
  hostel_id UUID NOT NULL REFERENCES hostels(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  beds INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT hostel_rooms_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 80),
  CONSTRAINT hostel_rooms_beds_check CHECK (beds >= 1 AND beds <= 40)
);
CREATE UNIQUE INDEX IF NOT EXISTS hostel_rooms_name_uidx ON hostel_rooms (hostel_id, lower(name));

CREATE TABLE IF NOT EXISTS hostel_boarders (
  id UUID PRIMARY KEY,
  hostel_id UUID NOT NULL REFERENCES hostels(id) ON DELETE RESTRICT,
  room_id UUID NOT NULL REFERENCES hostel_rooms(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  assigned_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ledger_charge_id UUID,
  CONSTRAINT hostel_boarders_term_uid UNIQUE (student_id, academic_term_id)
);
CREATE INDEX IF NOT EXISTS hostel_boarders_hostel_idx ON hostel_boarders (hostel_id, academic_term_id);
CREATE INDEX IF NOT EXISTS hostel_boarders_room_idx ON hostel_boarders (room_id, academic_term_id);

CREATE TABLE IF NOT EXISTS hostel_incidents (
  id UUID PRIMARY KEY,
  hostel_id UUID REFERENCES hostels(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  incident_date DATE NOT NULL,
  incident_time TEXT NOT NULL,
  fatality_code TEXT NOT NULL,
  support_needs TEXT NOT NULL DEFAULT '',
  other_comments TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT hostel_incidents_title_check CHECK (length(trim(title)) > 0 AND length(title) <= 200),
  CONSTRAINT hostel_incidents_time_check CHECK (incident_time ~ '^\d{2}:\d{2}$'),
  CONSTRAINT hostel_incidents_fatality_check CHECK (fatality_code IN ('none', 'injury', 'fatality')),
  CONSTRAINT hostel_incidents_comments_check CHECK (length(other_comments) <= 2000)
);
CREATE INDEX IF NOT EXISTS hostel_incidents_date_idx ON hostel_incidents (incident_date DESC);

CREATE TABLE IF NOT EXISTS hostel_visitors (
  id UUID PRIMARY KEY,
  hostel_id UUID NOT NULL REFERENCES hostels(id) ON DELETE RESTRICT,
  student_id UUID REFERENCES student_profiles(id) ON DELETE RESTRICT,
  visitor_name TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  arrived_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  CONSTRAINT hostel_visitors_name_check CHECK (length(trim(visitor_name)) > 0 AND length(visitor_name) <= 160),
  CONSTRAINT hostel_visitors_purpose_check CHECK (length(purpose) <= 500)
);
CREATE INDEX IF NOT EXISTS hostel_visitors_hostel_idx ON hostel_visitors (hostel_id, arrived_at DESC);

CREATE TABLE IF NOT EXISTS hostel_leave_outs (
  id UUID PRIMARY KEY,
  hostel_id UUID NOT NULL REFERENCES hostels(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT hostel_leave_reason_check CHECK (length(trim(reason)) > 0 AND length(reason) <= 500),
  CONSTRAINT hostel_leave_dates_check CHECK (ends_on >= starts_on),
  CONSTRAINT hostel_leave_status_check CHECK (status IN ('pending', 'approved', 'denied', 'returned'))
);
CREATE INDEX IF NOT EXISTS hostel_leave_outs_hostel_idx ON hostel_leave_outs (hostel_id, starts_on DESC);
