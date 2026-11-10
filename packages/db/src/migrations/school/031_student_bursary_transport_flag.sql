-- Bursary-owned transport opt-in on invoices; bio transport/risk are derived from fee accounts.

ALTER TABLE student_invoices
  ADD COLUMN IF NOT EXISTS uses_school_transport BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS student_invoices_transport_idx
  ON student_invoices (student_id)
  WHERE uses_school_transport = true AND status = 'issued';
