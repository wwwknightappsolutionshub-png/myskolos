-- Pupil ID card QR tokens / card numbers + daily attendance clock stamps.
-- QR tokens are capability secrets printed on the card (anyone with the card can open
-- the verification page). Clock in/out still requires an authenticated form teacher
-- (or school_admin) for the pupil's class — not anonymous.

ALTER TABLE student_id_cards
  ADD COLUMN IF NOT EXISTS card_number TEXT,
  ADD COLUMN IF NOT EXISTS qr_token TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS student_id_cards_card_number_uidx
  ON student_id_cards (card_number)
  WHERE card_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS student_id_cards_qr_token_uidx
  ON student_id_cards (qr_token)
  WHERE qr_token IS NOT NULL;

ALTER TABLE attendance_records
  ADD COLUMN IF NOT EXISTS clocked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS clocked_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS clocked_in_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS clocked_out_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL;

ALTER TABLE attendance_records DROP CONSTRAINT IF EXISTS attendance_clock_order_check;
ALTER TABLE attendance_records
  ADD CONSTRAINT attendance_clock_order_check
  CHECK (
    clocked_out_at IS NULL
    OR clocked_in_at IS NULL
    OR clocked_out_at >= clocked_in_at
  );

CREATE INDEX IF NOT EXISTS attendance_records_clock_in_idx
  ON attendance_records (clocked_in_at)
  WHERE clocked_in_at IS NOT NULL;
