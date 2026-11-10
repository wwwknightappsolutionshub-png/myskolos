-- Store a one-way verifier instead of the printable PIN after the generate response.
ALTER TABLE result_pins
  ADD COLUMN IF NOT EXISTS pin_code_hash TEXT;

ALTER TABLE result_pins
  ALTER COLUMN pin_code DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS result_pins_hash_uidx
  ON result_pins (pin_code_hash)
  WHERE pin_code_hash IS NOT NULL;
