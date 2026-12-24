-- Marketing site contact inquiries (control-plane leads inbox).

CREATE TABLE IF NOT EXISTS platform_marketing_leads (
  id UUID PRIMARY KEY,
  email_normalized TEXT NOT NULL,
  name TEXT NOT NULL,
  organisation TEXT NOT NULL,
  message TEXT NOT NULL,
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_inquiry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  welcome_email_last_sent_at TIMESTAMPTZ,
  CONSTRAINT platform_marketing_leads_email_uidx UNIQUE (email_normalized),
  CONSTRAINT platform_marketing_leads_email_nonempty CHECK (length(trim(email_normalized)) > 0),
  CONSTRAINT platform_marketing_leads_name_nonempty CHECK (length(trim(name)) > 0)
);

CREATE INDEX IF NOT EXISTS platform_marketing_leads_last_inquiry_idx
  ON platform_marketing_leads (last_inquiry_at DESC);

ALTER TABLE platform_email_templates
  DROP CONSTRAINT IF EXISTS platform_email_templates_system_key_check;

ALTER TABLE platform_email_templates
  ADD CONSTRAINT platform_email_templates_system_key_check CHECK (
    system_key IS NULL OR system_key IN (
      'new_tenant_registration',
      'incomplete_onboarding',
      'trial_period_ending',
      'successful_onboarded',
      'marketing_lead_welcome'
    )
  );

INSERT INTO platform_email_templates (
  id, slug, system_key, name, description, subject, preheader, heading, body_html,
  cta_label, cta_url, footer_html, is_system
) VALUES
(
  'a1000000-0000-4000-8000-000000000005',
  'marketing-lead-welcome',
  'marketing_lead_welcome',
  'Marketing lead welcome',
  'Autoresponse after a public marketing contact form submission.',
  'We''ve received your interest — you will be welcome shortly',
  'Thanks for reaching out about MySkolOS.',
  'Thank you for your interest',
  '<p>Hello {{leadName}},</p><p>We''ve received your interest. You will be welcome shortly.</p><p>Our team will follow up about <strong>{{organisation}}</strong> at {{leadEmail}}.</p>',
  'Visit MySkolOS',
  '{{marketingUrl}}',
  '<p>This is an automated message from MySkolOS. Please do not reply to this address unless instructed.</p>',
  true
)
ON CONFLICT (slug) DO NOTHING;