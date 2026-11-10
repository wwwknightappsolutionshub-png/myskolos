-- Step 14: library fine → pending student_charges (authoritative fee ledger).
-- One charge per loan. Invoiced charges are not rewritten.
-- Table count unchanged (column only).

ALTER TABLE library_loans
  ADD COLUMN IF NOT EXISTS ledger_charge_id UUID REFERENCES student_charges (id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS library_loans_charge_uidx
  ON library_loans (ledger_charge_id)
  WHERE ledger_charge_id IS NOT NULL;
