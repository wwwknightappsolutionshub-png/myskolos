-- L2 school-local chart of accounts (ACC-01). Not IFRS. Integer kobo journals
-- already post to the seeded codes in ledger_journal_lines.account_code.

CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  parent_id UUID REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT chart_of_accounts_code_check CHECK (
    length(trim(code)) >= 3 AND length(code) <= 16
  ),
  CONSTRAINT chart_of_accounts_name_check CHECK (
    length(trim(name)) >= 3 AND length(name) <= 80
  ),
  CONSTRAINT chart_of_accounts_type_check CHECK (
    type IN ('asset', 'liability', 'equity', 'income', 'expense')
  ),
  CONSTRAINT chart_of_accounts_parent_self_check CHECK (parent_id IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX IF NOT EXISTS chart_of_accounts_code_uidx ON chart_of_accounts (lower(code));
CREATE INDEX IF NOT EXISTS chart_of_accounts_parent_idx ON chart_of_accounts (parent_id);
CREATE INDEX IF NOT EXISTS chart_of_accounts_type_idx ON chart_of_accounts (type, code);

INSERT INTO chart_of_accounts (id, code, name, type, parent_id, active, system)
SELECT v.id, v.code, v.name, v.type, v.parent_id, TRUE, TRUE
FROM (
  VALUES
    ('00000000-0000-4000-8000-000000000c10'::uuid, '1000', 'Staff-recorded cash', 'asset', NULL::uuid),
    ('00000000-0000-4000-8000-000000000c11'::uuid, '1100', 'Fees receivable', 'asset', NULL::uuid),
    ('00000000-0000-4000-8000-000000000c22'::uuid, '2200', 'PAYE / payroll deductions payable', 'liability', NULL::uuid),
    ('00000000-0000-4000-8000-000000000c41'::uuid, '4100', 'Fee income', 'income', NULL::uuid),
    ('00000000-0000-4000-8000-000000000c45'::uuid, '4105', 'Fee discounts', 'income', '00000000-0000-4000-8000-000000000c41'::uuid),
    ('00000000-0000-4000-8000-000000000c51'::uuid, '5100', 'Operating expenses', 'expense', NULL::uuid),
    ('00000000-0000-4000-8000-000000000c52'::uuid, '5200', 'Payroll expense', 'expense', NULL::uuid)
) AS v(id, code, name, type, parent_id)
WHERE NOT EXISTS (SELECT 1 FROM chart_of_accounts c WHERE c.code = v.code);
