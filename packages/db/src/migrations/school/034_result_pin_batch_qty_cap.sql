-- Tighten result PIN batch size (app + DB). Existing 033 allowed up to 5000.
ALTER TABLE result_pin_batches DROP CONSTRAINT IF EXISTS result_pin_batch_qty_check;
ALTER TABLE result_pin_batches
  ADD CONSTRAINT result_pin_batch_qty_check CHECK (quantity >= 1 AND quantity <= 1000);
