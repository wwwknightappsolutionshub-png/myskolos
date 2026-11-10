-- Facilities → Transport + shared school calendar.
-- Roles: driver, bus_coordinator. SOS contacts live on School setup.

INSERT INTO roles (id, description) VALUES
  ('driver', 'Transport driver (non-academic staff)'),
  ('bus_coordinator', 'Bus coordinator (non-academic staff)')
ON CONFLICT DO NOTHING;

ALTER TABLE in_app_notifications DROP CONSTRAINT IF EXISTS in_app_notifications_kind_check;
ALTER TABLE in_app_notifications ADD CONSTRAINT in_app_notifications_kind_check
  CHECK (
    kind IN (
      'chat_message',
      'school_broadcast',
      'platform_broadcast',
      'system',
      'transport'
    )
  );

CREATE TABLE IF NOT EXISTS security_operatives (
  id UUID PRIMARY KEY,
  display_name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id) ON DELETE RESTRICT,
  CONSTRAINT security_operatives_name_check CHECK (length(trim(display_name)) > 0 AND length(display_name) <= 120),
  CONSTRAINT security_operatives_phone_check CHECK (length(trim(phone_e164)) >= 8 AND length(phone_e164) <= 20)
);
CREATE INDEX IF NOT EXISTS security_operatives_phone_idx ON security_operatives (phone_e164);

CREATE TABLE IF NOT EXISTS calendar_events (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  event_date DATE NOT NULL,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  source_type TEXT,
  source_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT calendar_events_title_check CHECK (length(trim(title)) > 0 AND length(title) <= 200)
);
CREATE INDEX IF NOT EXISTS calendar_events_date_idx ON calendar_events (event_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS calendar_events_source_uidx
  ON calendar_events (source_type, source_id)
  WHERE source_type IS NOT NULL AND source_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS transport_vehicles (
  id UUID PRIMARY KEY,
  plate_number TEXT NOT NULL,
  seat_count INT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  last_serviced_on DATE,
  next_service_on DATE,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_vehicles_plate_check CHECK (length(trim(plate_number)) > 0 AND length(plate_number) <= 32),
  CONSTRAINT transport_vehicles_seats_check CHECK (seat_count > 0 AND seat_count <= 200)
);
CREATE UNIQUE INDEX IF NOT EXISTS transport_vehicles_plate_uidx ON transport_vehicles (lower(plate_number));

CREATE TABLE IF NOT EXISTS transport_vehicle_docs (
  id UUID PRIMARY KEY,
  vehicle_id UUID NOT NULL REFERENCES transport_vehicles(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  detected_mime TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  scan_status TEXT NOT NULL DEFAULT 'pending',
  scan_engine TEXT,
  scan_detail TEXT,
  uploaded_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_vehicle_docs_size_check CHECK (byte_size > 0 AND byte_size <= 5242880),
  CONSTRAINT transport_vehicle_docs_scan_check CHECK (
    scan_status IN ('pending', 'clean', 'infected', 'failed', 'unavailable')
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS transport_vehicle_docs_storage_uidx ON transport_vehicle_docs (storage_key);

CREATE TABLE IF NOT EXISTS transport_drivers (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  whatsapp_number TEXT,
  contact_details TEXT NOT NULL DEFAULT '',
  license_number TEXT NOT NULL DEFAULT '',
  license_expiry DATE,
  health_concern TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_drivers_name_check CHECK (length(trim(full_name)) > 0 AND length(full_name) <= 160)
);
CREATE UNIQUE INDEX IF NOT EXISTS transport_drivers_account_uidx ON transport_drivers (account_id);

CREATE TABLE IF NOT EXISTS transport_routes (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  vehicle_id UUID NOT NULL REFERENCES transport_vehicles(id) ON DELETE RESTRICT,
  driver_id UUID REFERENCES transport_drivers(id) ON DELETE SET NULL,
  pickup_time TEXT NOT NULL,
  dropoff_time TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_routes_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 160),
  CONSTRAINT transport_routes_time_check CHECK (
    pickup_time ~ '^\d{2}:\d{2}$' AND dropoff_time ~ '^\d{2}:\d{2}$'
  )
);
CREATE INDEX IF NOT EXISTS transport_routes_vehicle_idx ON transport_routes (vehicle_id);
CREATE INDEX IF NOT EXISTS transport_routes_driver_idx ON transport_routes (driver_id);

CREATE TABLE IF NOT EXISTS transport_stops (
  id UUID PRIMARY KEY,
  route_id UUID NOT NULL REFERENCES transport_routes(id) ON DELETE CASCADE,
  sequence_no INT NOT NULL,
  name TEXT NOT NULL,
  pickup_time TEXT,
  dropoff_time TEXT,
  CONSTRAINT transport_stops_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 160),
  CONSTRAINT transport_stops_seq_check CHECK (sequence_no > 0 AND sequence_no <= 200)
);
CREATE UNIQUE INDEX IF NOT EXISTS transport_stops_route_seq_uidx ON transport_stops (route_id, sequence_no);

CREATE TABLE IF NOT EXISTS transport_route_students (
  id UUID PRIMARY KEY,
  route_id UUID NOT NULL REFERENCES transport_routes(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  pickup_time TEXT,
  dropoff_time TEXT,
  assigned_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ledger_charge_id UUID,
  CONSTRAINT transport_route_students_time_check CHECK (
    (pickup_time IS NULL OR pickup_time ~ '^\d{2}:\d{2}$')
    AND (dropoff_time IS NULL OR dropoff_time ~ '^\d{2}:\d{2}$')
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS transport_route_students_term_uidx
  ON transport_route_students (student_id, academic_term_id);
CREATE INDEX IF NOT EXISTS transport_route_students_route_idx
  ON transport_route_students (route_id, academic_term_id);

CREATE TABLE IF NOT EXISTS transport_scans (
  id UUID PRIMARY KEY,
  route_id UUID NOT NULL REFERENCES transport_routes(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  actor_account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  scan_date DATE NOT NULL,
  leg TEXT NOT NULL,
  action TEXT NOT NULL,
  client_event_id TEXT NOT NULL,
  latitude TEXT,
  longitude TEXT,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_scans_leg_check CHECK (leg IN ('am', 'pm')),
  CONSTRAINT transport_scans_action_check CHECK (action IN ('onboard', 'offboard'))
);
CREATE UNIQUE INDEX IF NOT EXISTS transport_scans_client_uidx ON transport_scans (client_event_id);
CREATE INDEX IF NOT EXISTS transport_scans_day_idx ON transport_scans (scan_date, route_id);

CREATE TABLE IF NOT EXISTS transport_fatality_options (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  system BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_fatality_code_check CHECK (length(trim(code)) > 0 AND length(code) <= 40),
  CONSTRAINT transport_fatality_label_check CHECK (length(trim(label)) > 0 AND length(label) <= 80)
);
CREATE UNIQUE INDEX IF NOT EXISTS transport_fatality_code_uidx ON transport_fatality_options (lower(code));

INSERT INTO transport_fatality_options (id, code, label, system) VALUES
  ('00000000-0000-4000-8000-0000000000f1', 'none', 'None', true),
  ('00000000-0000-4000-8000-0000000000f2', 'injury', 'Injury', true),
  ('00000000-0000-4000-8000-0000000000f3', 'fatality', 'Fatality', true)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS transport_incidents (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  incident_date DATE NOT NULL,
  incident_time TEXT NOT NULL,
  fatality_code TEXT NOT NULL,
  support_needs TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_incidents_title_check CHECK (length(trim(title)) > 0 AND length(title) <= 200),
  CONSTRAINT transport_incidents_time_check CHECK (incident_time ~ '^\d{2}:\d{2}$')
);
CREATE INDEX IF NOT EXISTS transport_incidents_date_idx ON transport_incidents (incident_date DESC);

CREATE TABLE IF NOT EXISTS transport_fee_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  fee_category_id UUID REFERENCES fee_categories(id) ON DELETE RESTRICT,
  fee_catalog_item_id UUID REFERENCES fee_catalog_items(id) ON DELETE RESTRICT,
  amount_kobo BIGINT NOT NULL DEFAULT 0,
  updated_by UUID REFERENCES school_accounts(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_fee_amount_check CHECK (amount_kobo >= 0 AND amount_kobo <= 100000000000)
);
INSERT INTO transport_fee_settings (id, amount_kobo) VALUES (1, 0)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS transport_reminder_receipts (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL,
  subject_id UUID NOT NULL,
  fire_on DATE NOT NULL,
  channel TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_reminder_kind_check CHECK (kind IN ('vehicle_service', 'license_expiry')),
  CONSTRAINT transport_reminder_channel_check CHECK (channel IN ('in_app', 'email', 'whatsapp'))
);
CREATE UNIQUE INDEX IF NOT EXISTS transport_reminder_receipts_uidx
  ON transport_reminder_receipts (kind, subject_id, fire_on, channel);

CREATE TABLE IF NOT EXISTS transport_sos_events (
  id UUID PRIMARY KEY,
  actor_account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  latitude TEXT,
  longitude TEXT,
  sms_status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
