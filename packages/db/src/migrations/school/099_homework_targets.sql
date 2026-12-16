-- Homework priority, optional pupil targets, and a link to an accepted private document.
-- File types and size stay on the existing document rules (PDF, JPG, PNG; DOC_MAX_BYTES).

ALTER TABLE homework_tasks
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'medium';

ALTER TABLE homework_tasks DROP CONSTRAINT IF EXISTS homework_tasks_priority_check;
ALTER TABLE homework_tasks
  ADD CONSTRAINT homework_tasks_priority_check
  CHECK (priority IN ('low', 'medium', 'high'));

CREATE TABLE IF NOT EXISTS homework_task_students (
  task_id UUID NOT NULL REFERENCES homework_tasks(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, student_id)
);

CREATE TABLE IF NOT EXISTS homework_task_documents (
  task_id UUID NOT NULL REFERENCES homework_tasks(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES school_documents(id) ON DELETE RESTRICT,
  PRIMARY KEY (task_id, document_id)
);
