-- L1 TIM-01: dated cover-teacher overlay on an existing class_timetable_slots row.
-- Does not rewrite the weekly grid. Cancel is a recorded reversal (cancelled_at), not DELETE.
-- Clash and weekday matching are enforced in application transactions.

CREATE TABLE IF NOT EXISTS timetable_substitutions (
  id UUID PRIMARY KEY,
  slot_id UUID NOT NULL REFERENCES class_timetable_slots (id) ON DELETE RESTRICT,
  on_date DATE NOT NULL,
  cover_staff_profile_id UUID NOT NULL REFERENCES staff_profiles (id) ON DELETE RESTRICT,
  cover_room_id UUID REFERENCES teaching_rooms (id) ON DELETE RESTRICT,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT timetable_substitutions_status_check CHECK (status IN ('active', 'cancelled')),
  CONSTRAINT timetable_substitutions_reason_len CHECK (reason IS NULL OR length(reason) <= 500),
  CONSTRAINT timetable_substitutions_cancel_pair CHECK (
    (status = 'active' AND cancelled_at IS NULL AND cancelled_by IS NULL)
    OR (status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS timetable_substitutions_active_slot_date_uidx
  ON timetable_substitutions (slot_id, on_date)
  WHERE cancelled_at IS NULL;

CREATE INDEX IF NOT EXISTS timetable_substitutions_date_idx
  ON timetable_substitutions (on_date);

CREATE INDEX IF NOT EXISTS timetable_substitutions_cover_idx
  ON timetable_substitutions (cover_staff_profile_id, on_date)
  WHERE cancelled_at IS NULL;
