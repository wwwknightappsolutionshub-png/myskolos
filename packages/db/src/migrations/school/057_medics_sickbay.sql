ALTER TABLE in_app_notifications DROP CONSTRAINT IF EXISTS in_app_notifications_kind_check;
ALTER TABLE in_app_notifications ADD CONSTRAINT in_app_notifications_kind_check
  CHECK (
    kind IN (
      'chat_message',
      'school_broadcast',
      'platform_broadcast',
      'system',
      'transport',
      'hostel',
      'medics'
    )
  );

ALTER TABLE student_sickbay_visits
  ADD COLUMN IF NOT EXISTS action_taken TEXT,
  ADD COLUMN IF NOT EXISTS sent_home BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS sickbay_visit_medicines (
  id UUID PRIMARY KEY,
  visit_id UUID NOT NULL REFERENCES student_sickbay_visits(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  CONSTRAINT sickbay_visit_medicines_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 80)
);

CREATE INDEX IF NOT EXISTS sickbay_visit_medicines_visit_idx
  ON sickbay_visit_medicines (visit_id);
