-- Allow gateway-confirmed fee payment rails (Bachs + Flutterwave) alongside Paystack legacy.

ALTER TABLE fee_payments DROP CONSTRAINT IF EXISTS payment_method_check;
ALTER TABLE fee_payments ADD CONSTRAINT payment_method_check
  CHECK (method IN ('cash', 'bank_transfer', 'pos', 'other', 'paystack', 'bachs', 'flutterwave'));