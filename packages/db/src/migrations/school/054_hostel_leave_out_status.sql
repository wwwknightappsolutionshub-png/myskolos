-- Leave-out: mark out / back, and late when not back on time. Display only; no message.

ALTER TABLE hostel_leave_outs DROP CONSTRAINT IF EXISTS hostel_leave_status_check;
ALTER TABLE hostel_leave_outs ADD CONSTRAINT hostel_leave_status_check
  CHECK (status IN ('pending', 'approved', 'denied', 'out', 'returned', 'late'));
