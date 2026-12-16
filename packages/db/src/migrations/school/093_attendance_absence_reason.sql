-- Daily-register absence detail. Extends attendance_records.
-- excused remains an authorised absence. absent is unauthorised unless absence_authorised is true.
-- Reason codes match the approved attendance screens. They are not a ministry code list.

ALTER TABLE attendance_records
  ADD COLUMN IF NOT EXISTS absence_reason TEXT,
  ADD COLUMN IF NOT EXISTS absence_authorised BOOLEAN;

ALTER TABLE attendance_records DROP CONSTRAINT IF EXISTS attendance_absence_reason_check;
ALTER TABLE attendance_records
  ADD CONSTRAINT attendance_absence_reason_check CHECK (
    absence_reason IS NULL
    OR absence_reason IN (
      'illness',
      'medical_appointment',
      'family_matter',
      'transport',
      'other'
    )
  );

ALTER TABLE attendance_records DROP CONSTRAINT IF EXISTS attendance_absence_scope_check;
ALTER TABLE attendance_records
  ADD CONSTRAINT attendance_absence_scope_check CHECK (
    (
      status IN ('present', 'late')
      AND absence_reason IS NULL
      AND absence_authorised IS NULL
    )
    OR (
      status = 'excused'
      AND (absence_authorised IS NULL OR absence_authorised = true)
    )
    OR status = 'absent'
  );
