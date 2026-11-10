import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const kobo = z.number().int().positive();

export const PayItemKindSchema = z.enum(['earning', 'deduction']);

export const PayPeriodCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  startsOn: isoDate,
  endsOn: isoDate,
});

export const StaffPayItemsReplaceSchema = z.object({
  items: z
    .array(
      z.object({
        kind: PayItemKindSchema,
        code: z.string().trim().min(1).max(40),
        description: z.string().trim().min(1).max(160),
        amountKobo: kobo,
      }),
    )
    .max(40),
});

export const PayrollRunCreateSchema = z.object({
  payPeriodId: z.string().uuid(),
});

export const PayrollEntryCreateSchema = z
  .object({
    periodMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    staffId: z.string().uuid(),
    grossKobo: kobo,
    deductions: z
      .array(
        z
          .object({
            amountKobo: kobo,
            description: z.string().trim().min(1).max(160),
          })
          .strict(),
      )
      .max(20)
      .default([]),
    comments: z.string().trim().max(500).optional(),
  })
  .strict();

export const PayrollLinePatchSchema = z
  .object({
    amountKobo: kobo,
  })
  .strict();

export const PayrollDisputeCreateSchema = z
  .object({
    reason: z.string().trim().min(10).max(800),
    lineCode: z.string().trim().min(1).max(40).optional(),
  })
  .strict();

export const PayrollDisputeReplySchema = z
  .object({
    body: z.string().trim().min(2).max(800),
  })
  .strict();

export const PayrollAdvanceCreateSchema = z
  .object({
    amountKobo: kobo,
    reason: z.string().trim().min(10).max(800),
  })
  .strict();

export const PayrollAdvancePatchSchema = z
  .object({
    status: z.enum(['accepted', 'declined', 'closed']),
  })
  .strict();
