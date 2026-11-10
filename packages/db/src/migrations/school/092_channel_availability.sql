-- DEC-INT-01/07/08/09: the school's own channel switches.
-- Email and SMS switches already exist as notify_email / notify_sms.
-- Web Push was forced off; the school may now choose it. Delivery still waits on platform gates.
-- Online fee collection stays off (DEC-INT-02).

ALTER TABLE school_control_settings
  DROP CONSTRAINT IF EXISTS school_control_push_off_check;

ALTER TABLE school_control_settings
  ADD COLUMN IF NOT EXISTS whatsapp_school_enabled BOOLEAN NOT NULL DEFAULT false;

UPDATE school_payment_setup
SET accept_paystack = false
WHERE accept_paystack = true;
