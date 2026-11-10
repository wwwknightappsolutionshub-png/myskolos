-- Step 17 (2026-11-09): platform-owner public documents, brand slots, testimonials, and plan modules.
-- No pupil data. No invented testimonials. Existing plans keep their current modules.

ALTER TABLE platform_plans
  ADD COLUMN IF NOT EXISTS annual_price_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_label TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tax_rate_bps INT,
  ADD COLUMN IF NOT EXISTS tax_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS publication_status TEXT NOT NULL DEFAULT 'draft';

ALTER TABLE platform_plans DROP CONSTRAINT IF EXISTS platform_plans_annual_nonneg;
ALTER TABLE platform_plans
  ADD CONSTRAINT platform_plans_annual_nonneg CHECK (annual_price_minor >= 0);

ALTER TABLE platform_plans DROP CONSTRAINT IF EXISTS platform_plans_tax_bps_check;
ALTER TABLE platform_plans
  ADD CONSTRAINT platform_plans_tax_bps_check
  CHECK (tax_rate_bps IS NULL OR (tax_rate_bps >= 0 AND tax_rate_bps <= 10000));

ALTER TABLE platform_plans DROP CONSTRAINT IF EXISTS platform_plans_publication_check;
ALTER TABLE platform_plans
  ADD CONSTRAINT platform_plans_publication_check
  CHECK (publication_status IN ('draft', 'published', 'archived'));

CREATE TABLE IF NOT EXISTS platform_plan_modules (
  plan_id UUID NOT NULL REFERENCES platform_plans(id) ON DELETE CASCADE,
  module_code TEXT NOT NULL,
  PRIMARY KEY (plan_id, module_code)
);

CREATE TABLE IF NOT EXISTS platform_plan_events (
  id UUID PRIMARY KEY,
  plan_id UUID NOT NULL REFERENCES platform_plans(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  actor_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO platform_plan_modules (plan_id, module_code)
SELECT p.id, c.id
FROM platform_plans p
CROSS JOIN platform_module_catalogue c
WHERE c.available = true
ON CONFLICT DO NOTHING;

INSERT INTO platform_module_catalogue (id, name, pilot_posture, available) VALUES
  ('hostels', 'Hostels', 'School module', true),
  ('library', 'Library', 'School module', true),
  ('transport', 'Transport', 'School module', true),
  ('cbt', 'Local examinations', 'School module', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO platform_plan_modules (plan_id, module_code)
SELECT p.id, m.id
FROM platform_plans p
CROSS JOIN (VALUES ('hostels'), ('library'), ('transport'), ('cbt')) AS m(id)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS platform_public_documents (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  effective_on DATE,
  revision INT NOT NULL DEFAULT 1,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_public_documents_kind_check CHECK (kind IN ('privacy', 'data_processing')),
  CONSTRAINT platform_public_documents_status_check CHECK (status IN ('draft', 'published'))
);

CREATE TABLE IF NOT EXISTS platform_public_document_revisions (
  id UUID PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES platform_public_documents(id) ON DELETE CASCADE,
  revision INT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  effective_on DATE,
  actor_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS platform_testimonials (
  id UUID PRIMARY KEY,
  quote TEXT NOT NULL,
  attribution TEXT NOT NULL,
  role_label TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  alt_text TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_testimonials_status_check CHECK (status IN ('draft', 'published'))
);

CREATE TABLE IF NOT EXISTS platform_brand_assets (
  id UUID PRIMARY KEY,
  slot TEXT NOT NULL UNIQUE,
  alt_text TEXT NOT NULL DEFAULT '',
  media_path TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_brand_assets_slot_check CHECK (
    slot IN ('primary_logo', 'logo_on_dark', 'logo_on_light', 'imagery')
  ),
  CONSTRAINT platform_brand_assets_status_check CHECK (status IN ('draft', 'published'))
);

INSERT INTO platform_public_documents (id, kind, title, body, status, effective_on, revision)
VALUES
  (
    'b1000000-0000-4000-8000-000000000001',
    'privacy',
    'Privacy notice',
    'Owner statement published 2026-11-09. This is not an independent legal opinion and it does not state a regulator registration number.

The school decides why personal data about its pupils, parents and staff is collected. MySkolOS processes that data for the school. Synthetic records stay available for development, testing and demonstration. Real school records may be stored when the platform owner adds them. Permissions, sign-in, and one database per school still apply.

On 2026-10-27 the owner recorded that a data-protection impact assessment and Nigeria Data Protection Commission registration are not required. That is the owner''s position. No counsel opinion is filed here.

Bank Verification Numbers are not collected. Reference screenshots are not shown on this page.',
    'published',
    '2026-11-09',
    1
  ),
  (
    'b1000000-0000-4000-8000-000000000002',
    'data_processing',
    'Data processing',
    'Owner statement published 2026-11-09. This is not an independent legal opinion.

The school is the organisation responsible for the personal data. MySkolOS handles that data for the school. The longer owner draft remains in the product records. This page does not add clauses, and it does not describe Bank Verification Number collection, because that collection is prohibited.

On 2026-11-09 the platform owner confirmed that hosting Nigerian school data in the United Kingdom, and the proposed transfer to that host, is legally acceptable to the owner. No counsel opinion or regulator approval is filed in this product. The exact backup product, region and encryption keys are still infrastructure work.

Support staff do not browse school records by default. Access is time-limited, needs a written reason, a separate approval, and an audit record.',
    'published',
    '2026-11-09',
    1
  )
ON CONFLICT (kind) DO NOTHING;

INSERT INTO platform_plans (
  id, code, name, description, monthly_price_minor, annual_price_minor, currency, active,
  publication_status, tax_label, tax_note
)
VALUES (
  'a1000000-0000-4000-8000-000000000017',
  'sample-illustrative',
  'Sample — not an approved price',
  'Illustrative only. Public pages read on 2026-11-09 showed other Nigerian school products charging about ₦400 to ₦2,500 per student per term (Oponeko, SchoolOS, Edurive, EduMatrix, Edjuno). Those figures are not a MySkolOS price and not tax advice.',
  0,
  0,
  'NGN',
  false,
  'draft',
  '',
  'Set a tax label here if you want one shown. This note is not tax advice.'
)
ON CONFLICT (code) DO NOTHING;
