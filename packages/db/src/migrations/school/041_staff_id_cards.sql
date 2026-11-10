-- Staff ID cards per academic session + daily clock stamps (parallel to pupil ID).
-- Cards are school-local identity for the selected academic year only.
-- QR tokens are capability secrets; clock in/out still requires an authenticated
-- school_admin or the staff member linked to the card.

ALTER TABLE staff_profiles
  ADD COLUMN IF NOT EXISTS photo_document_id UUID REFERENCES school_documents (id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS staff_id_cards (
  id UUID PRIMARY KEY,
  staff_id UUID NOT NULL REFERENCES staff_profiles (id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'issued',
  card_number TEXT,
  qr_token TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  issued_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT staff_id_cards_status_check CHECK (status IN ('issued'))
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_id_cards_staff_year_uidx
  ON staff_id_cards (staff_id, academic_year_id);

CREATE UNIQUE INDEX IF NOT EXISTS staff_id_cards_card_number_uidx
  ON staff_id_cards (card_number)
  WHERE card_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS staff_id_cards_qr_token_uidx
  ON staff_id_cards (qr_token)
  WHERE qr_token IS NOT NULL;

CREATE INDEX IF NOT EXISTS staff_id_cards_year_idx
  ON staff_id_cards (academic_year_id);

CREATE TABLE IF NOT EXISTS staff_clock_records (
  id UUID PRIMARY KEY,
  staff_id UUID NOT NULL REFERENCES staff_profiles (id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE RESTRICT,
  clock_date DATE NOT NULL,
  clocked_in_at TIMESTAMPTZ,
  clocked_out_at TIMESTAMPTZ,
  clocked_in_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  clocked_out_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_clock_order_check CHECK (
    clocked_out_at IS NULL
    OR clocked_in_at IS NULL
    OR clocked_out_at >= clocked_in_at
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_clock_staff_date_uidx
  ON staff_clock_records (staff_id, clock_date);

CREATE INDEX IF NOT EXISTS staff_clock_year_idx
  ON staff_clock_records (academic_year_id);
