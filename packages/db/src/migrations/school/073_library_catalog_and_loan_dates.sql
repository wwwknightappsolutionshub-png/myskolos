-- Library catalogue fields for family loan requests (Target A).
-- Requests still do not issue a physical copy; librarian/admin decide as before.

ALTER TABLE library_titles
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS subject TEXT NOT NULL DEFAULT '';

ALTER TABLE library_titles DROP CONSTRAINT IF EXISTS library_titles_category_len;
ALTER TABLE library_titles
  ADD CONSTRAINT library_titles_category_len CHECK (char_length(category) <= 80);

ALTER TABLE library_titles DROP CONSTRAINT IF EXISTS library_titles_subject_len;
ALTER TABLE library_titles
  ADD CONSTRAINT library_titles_subject_len CHECK (char_length(subject) <= 80);

ALTER TABLE library_loan_requests
  ADD COLUMN IF NOT EXISTS title_id UUID REFERENCES library_titles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS author TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS subject TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS loan_on DATE,
  ADD COLUMN IF NOT EXISTS return_on DATE;

ALTER TABLE library_loan_requests DROP CONSTRAINT IF EXISTS library_loan_requests_dates;
ALTER TABLE library_loan_requests
  ADD CONSTRAINT library_loan_requests_dates
  CHECK (return_on IS NULL OR loan_on IS NULL OR return_on >= loan_on);
