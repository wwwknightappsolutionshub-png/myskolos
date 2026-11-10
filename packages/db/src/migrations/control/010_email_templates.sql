-- Platform branded email templates (system + custom). Target A; not ESP proof.

CREATE TABLE IF NOT EXISTS platform_email_templates (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL,
  system_key TEXT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  preheader TEXT NOT NULL DEFAULT '',
  heading TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL DEFAULT '',
  cta_label TEXT NOT NULL DEFAULT '',
  cta_url TEXT NOT NULL DEFAULT '',
  footer_html TEXT NOT NULL DEFAULT '',
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_platform_account_id UUID,
  CONSTRAINT platform_email_templates_slug_uidx UNIQUE (slug),
  CONSTRAINT platform_email_templates_system_key_uidx UNIQUE (system_key),
  CONSTRAINT platform_email_templates_slug_nonempty CHECK (length(trim(slug)) > 0),
  CONSTRAINT platform_email_templates_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT platform_email_templates_subject_nonempty CHECK (length(trim(subject)) > 0),
  CONSTRAINT platform_email_templates_system_key_check CHECK (
    system_key IS NULL OR system_key IN (
      'new_tenant_registration',
      'incomplete_onboarding',
      'trial_period_ending',
      'successful_onboarded'
    )
  )
);

CREATE TABLE IF NOT EXISTS platform_email_template_sends (
  id UUID PRIMARY KEY,
  template_system_key TEXT NOT NULL,
  tenant_id UUID,
  recipient_email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  receipt_key TEXT NOT NULL,
  CONSTRAINT platform_email_template_sends_receipt_uidx UNIQUE (receipt_key)
);

INSERT INTO platform_email_templates (
  id, slug, system_key, name, description, subject, preheader, heading, body_html,
  cta_label, cta_url, footer_html, is_system
) VALUES
(
  'a1000000-0000-4000-8000-000000000001',
  'new-tenant-registration',
  'new_tenant_registration',
  'New Tenant Registration',
  'Sent when a school is provisioned and the owner must activate.',
  'Welcome to MySkolOS — activate {{schoolName}}',
  'Your school workspace is ready. Activate your owner account.',
  'Welcome to MySkolOS',
  '<p>Hello {{ownerName}},</p><p>Your school <strong>{{schoolName}}</strong> is ready. Create your school-owner password to continue into onboarding.</p><p>This secure link is valid for 7 days. Do not share it.</p>',
  'Activate your account',
  '{{activateUrl}}',
  '<p>If you did not expect this message, contact your MySkolOS platform provider.</p>',
  true
),
(
  'a1000000-0000-4000-8000-000000000002',
  'incomplete-onboarding',
  'incomplete_onboarding',
  'Incomplete Onboarding',
  'Day-3 / day-7 reminder while required setup is still open.',
  'MySkolOS reminder: finish school setup',
  'Required setup stages are still incomplete.',
  'Finish school setup',
  '<p>Hello {{ownerName}},</p><p>Your school still needs: <strong>{{incompleteStages}}</strong>.</p><p>Open Setup to complete profile, campuses and academic year. Staff directory remains optional.</p>',
  'Open Setup',
  '{{setupUrl}}',
  '<p>This is an automated reminder from MySkolOS.</p>',
  true
),
(
  'a1000000-0000-4000-8000-000000000003',
  'trial-period-ending',
  'trial_period_ending',
  'Trial Period Ending',
  'Template only until SaaS trial rules (OD-18) are decided. Preview and test-send available.',
  'Your MySkolOS trial ends on {{trialEndsOn}}',
  'Trial window is ending soon.',
  'Trial period ending',
  '<p>Hello {{ownerName}},</p><p>The trial for <strong>{{schoolName}}</strong> ends on <strong>{{trialEndsOn}}</strong>.</p><p>Contact your platform provider if you need more time or a paid plan.</p>',
  'Contact support',
  '{{supportUrl}}',
  '<p>Trial automation is not live until pricing decisions are recorded.</p>',
  true
),
(
  'a1000000-0000-4000-8000-000000000004',
  'successful-onboarded',
  'successful_onboarded',
  'Successful Onboarded',
  'Sent once when required school setup first becomes complete.',
  'MySkolOS setup complete for {{schoolName}}',
  'Required onboarding stages are done.',
  'You are set up',
  '<p>Hello {{ownerName}},</p><p>Required setup for <strong>{{schoolName}}</strong> is complete. You can continue into academics, students and day-to-day modules.</p>',
  'Go to Home',
  '{{homeUrl}}',
  '<p>Thank you for choosing MySkolOS.</p>',
  true
)
ON CONFLICT (system_key) DO NOTHING;
