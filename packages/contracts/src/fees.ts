import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const kobo = z.number().int().nonnegative().max(100_000_000_000);
const uuid = z.string().uuid();

export const FeeItemInputSchema = z
  .object({
    code: z.string().trim().min(1).max(40),
    description: z.string().trim().min(1).max(200),
    quantity: z.number().int().min(1).max(1000),
    unitPriceKobo: kobo,
  })
  .strict();

export const FeeScheduleCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    academicYearId: uuid,
    academicTermId: uuid,
    classGroupId: uuid,
    dueOn: isoDate,
    items: z.array(FeeItemInputSchema).min(1).max(50),
  })
  .strict();

export const FeeSchedulePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    dueOn: isoDate.optional(),
    items: z.array(FeeItemInputSchema).min(1).max(50).optional(),
  })
  .strict();

export const InvoiceDiscountInputSchema = z
  .object({
    studentId: uuid,
    kind: z.enum(['fixed', 'percent']),
    value: z.number().int().positive().max(100_000_000_000),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const InvoiceGenerateSchema = z
  .object({
    feeScheduleId: uuid,
    studentIds: z.array(uuid).min(1).max(200).optional(),
    /** At most one discount per student; applied only at issue (no stacking). */
    discounts: z.array(InvoiceDiscountInputSchema).max(200).optional(),
  })
  .strict();

export const InvoiceVoidSchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const PaymentRefundSchema = z
  .object({
    invoiceId: uuid,
    amountKobo: z.number().int().positive().max(100_000_000_000),
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(8).max(80),
  })
  .strict();

export const PaymentCreateSchema = z
  .object({
    studentId: uuid,
    amountKobo: z.number().int().positive().max(100_000_000_000),
    method: z.enum(['cash', 'bank_transfer', 'pos', 'other']),
    paidOn: isoDate,
    referenceText: z.string().trim().max(80).optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(80),
    allocations: z
      .array(
        z
          .object({
            invoiceId: uuid,
            amountKobo: z.number().int().positive().max(100_000_000_000),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

export const PaymentReverseSchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const ResultPinSaleCreateSchema = z
  .object({
    studentId: z.string().trim().min(1).max(64),
    academicTermId: uuid,
    quantity: z.number().int().min(1).max(200),
    unitPriceKobo: z.number().int().positive().max(100_000_000_000),
  })
  .strict();

export const ResultPinBatchGenerateSchema = z
  .object({
    academicTermId: uuid,
    quantity: z.number().int().min(1).max(1000),
    usesPerPin: z.number().int().min(1).max(100),
  })
  .strict();

export const ResultPinVoidSchema = z
  .object({
    serial: z.string().trim().min(1).max(64),
  })
  .strict();

export const ResultCheckerCheckSchema = z
  .object({
    pinCode: z.string().trim().min(1).max(32),
    admissionNumber: z.string().trim().min(1).max(64),
  })
  .strict();
