ALTER TABLE staff_profiles
  ADD COLUMN IF NOT EXISTS phone_whatsapp TEXT,
  ADD COLUMN IF NOT EXISTS address_line TEXT;

ALTER TABLE staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_phone_whatsapp_len;
ALTER TABLE staff_profiles
  ADD CONSTRAINT staff_profiles_phone_whatsapp_len
  CHECK (phone_whatsapp IS NULL OR length(trim(phone_whatsapp)) BETWEEN 6 AND 40);

ALTER TABLE staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_address_line_len;
ALTER TABLE staff_profiles
  ADD CONSTRAINT staff_profiles_address_line_len
  CHECK (address_line IS NULL OR length(trim(address_line)) BETWEEN 1 AND 200);
