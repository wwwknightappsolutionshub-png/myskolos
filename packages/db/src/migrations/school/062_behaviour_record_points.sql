ALTER TABLE student_behaviour_records
  ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES behaviour_point_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS points INT,
  ADD COLUMN IF NOT EXISTS category_name TEXT;

ALTER TABLE student_behaviour_records
  DROP CONSTRAINT IF EXISTS student_behaviour_points_check;

ALTER TABLE student_behaviour_records
  ADD CONSTRAINT student_behaviour_points_check
  CHECK (points IS NULL OR (points >= 1 AND points <= 10));
