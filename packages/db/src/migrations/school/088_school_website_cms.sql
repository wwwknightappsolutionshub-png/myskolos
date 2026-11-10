-- L8 WEB-01: per-school website CMS (not platform MKT-01).
-- Fixed page slugs only. No custom-domain automation. No pupil records on public pages.

CREATE TABLE IF NOT EXISTS school_website_pages (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  draft_body TEXT NOT NULL DEFAULT '',
  published_body TEXT,
  published_title TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  cover_document_id UUID REFERENCES school_documents (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES school_accounts (id),
  published_at TIMESTAMPTZ,
  published_by UUID REFERENCES school_accounts (id),
  CONSTRAINT school_website_pages_slug_check CHECK (slug IN ('home', 'about', 'leadership', 'admissions')),
  CONSTRAINT school_website_pages_status_check CHECK (status IN ('draft', 'published')),
  CONSTRAINT school_website_pages_title_check CHECK (char_length(trim(title)) BETWEEN 2 AND 160),
  CONSTRAINT school_website_pages_draft_check CHECK (char_length(draft_body) <= 20000),
  CONSTRAINT school_website_pages_pub_body_check CHECK (published_body IS NULL OR char_length(published_body) <= 20000)
);

CREATE UNIQUE INDEX IF NOT EXISTS school_website_pages_slug_uidx ON school_website_pages (slug);

CREATE TABLE IF NOT EXISTS website_assets (
  id UUID PRIMARY KEY,
  page_id UUID NOT NULL REFERENCES school_website_pages (id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES school_documents (id) ON DELETE RESTRICT,
  kind TEXT NOT NULL DEFAULT 'cover',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT website_assets_kind_check CHECK (kind IN ('cover'))
);

CREATE UNIQUE INDEX IF NOT EXISTS website_assets_page_cover_uidx
  ON website_assets (page_id) WHERE kind = 'cover';

CREATE TABLE IF NOT EXISTS website_publish_events (
  id UUID PRIMARY KEY,
  page_id UUID NOT NULL REFERENCES school_website_pages (id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  actor_account_id UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT website_publish_events_action_check CHECK (action IN ('publish', 'unpublish'))
);

CREATE INDEX IF NOT EXISTS website_publish_events_page_idx
  ON website_publish_events (page_id, created_at DESC);

CREATE TABLE IF NOT EXISTS school_seo_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  site_title TEXT NOT NULL DEFAULT '',
  site_description TEXT NOT NULL DEFAULT '',
  robots_index BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES school_accounts (id),
  CONSTRAINT school_seo_title_check CHECK (char_length(site_title) <= 80),
  CONSTRAINT school_seo_desc_check CHECK (char_length(site_description) <= 200)
);

INSERT INTO school_website_pages (id, slug, title, draft_body)
VALUES
  (gen_random_uuid(), 'home', 'Welcome', ''),
  (gen_random_uuid(), 'about', 'About', ''),
  (gen_random_uuid(), 'leadership', 'Leadership', ''),
  (gen_random_uuid(), 'admissions', 'Admissions', '')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO school_seo_settings (id, site_title, site_description, robots_index)
VALUES (1, '', '', false)
ON CONFLICT (id) DO NOTHING;
