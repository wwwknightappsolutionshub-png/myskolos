-- Memo GL reversals for voided invoices and reversed staff-recorded payments.
-- Still not IFRS. Integer kobo, NGN.

ALTER TABLE ledger_journals DROP CONSTRAINT IF EXISTS ledger_journals_source_check;
ALTER TABLE ledger_journals ADD CONSTRAINT ledger_journals_source_check CHECK (
  source_type IN (
    'invoice', 'payment', 'refund', 'expense', 'payroll',
    'invoice_void', 'payment_reverse'
  )
);
