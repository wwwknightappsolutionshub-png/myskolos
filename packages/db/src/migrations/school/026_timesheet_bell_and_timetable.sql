-- TIM-01 school-local bell schedule + class weekly timesheet (owner-unblocked 2026-10-30).
-- No subject/teacher assignment in this slice — slot activity_label only.
-- Not clash detection, rooms, substitution, or portal publish proof.

CREATE TABLE IF NOT EXISTS bell_schedules (
  id UUID PRIMARY KEY,
  week_days SMALLINT[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5]::SMALLINT[],
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT bell_schedules_week_days_nonempty CHECK (cardinality(week_days) > 0)
);

CREATE TABLE IF NOT EXISTS bell_periods (
  id UUID PRIMARY KEY,
  bell_schedule_id UUID NOT NULL REFERENCES bell_schedules (id) ON DELETE CASCADE,
  sort_order INT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'lesson',
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  CONSTRAINT bell_periods_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT bell_periods_kind_check CHECK (kind IN ('lesson', 'break', 'assembly', 'other')),
  CONSTRAINT bell_periods_range_check CHECK (ends_at > starts_at),
  CONSTRAINT bell_periods_sort_unique UNIQUE (bell_schedule_id, sort_order)
);

CREATE INDEX IF NOT EXISTS bell_periods_schedule_idx ON bell_periods (bell_schedule_id, sort_order);

CREATE TABLE IF NOT EXISTS class_timetables (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE RESTRICT,
  term_id UUID REFERENCES academic_terms (id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT class_timetables_status_check CHECK (status IN ('draft', 'published'))
);

CREATE UNIQUE INDEX IF NOT EXISTS class_timetables_year_uidx
  ON class_timetables (class_group_id, academic_year_id)
  WHERE term_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS class_timetables_term_uidx
  ON class_timetables (class_group_id, academic_year_id, term_id)
  WHERE term_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS class_timetable_slots (
  id UUID PRIMARY KEY,
  timetable_id UUID NOT NULL REFERENCES class_timetables (id) ON DELETE CASCADE,
  bell_period_id UUID NOT NULL REFERENCES bell_periods (id) ON DELETE RESTRICT,
  weekday SMALLINT NOT NULL,
  activity_label TEXT,
  CONSTRAINT class_timetable_slots_weekday_check CHECK (weekday BETWEEN 1 AND 7),
  CONSTRAINT class_timetable_slots_unique UNIQUE (timetable_id, bell_period_id, weekday)
);

CREATE INDEX IF NOT EXISTS class_timetable_slots_tt_idx
  ON class_timetable_slots (timetable_id);
