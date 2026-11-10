import { z } from 'zod';

export const PaystackAdapterSchema = z.enum(['none', 'outbox', 'live']);

export const PaystackSettingsUpsertSchema = z
  .object({
    adapter: PaystackAdapterSchema,
    secretRef: z.string().max(200).nullable().optional(),
    webhookSecretRef: z.string().max(200).nullable().optional(),
    publicKeyRef: z.string().max(200).nullable().optional(),
  })
  .strict();

export const FamilyFeeCheckoutSchema = z
  .object({
    invoiceId: z.string().uuid(),
  })
  .strict();

export const FamilyPinCheckoutSchema = z
  .object({
    academicTermId: z.string().uuid(),
    quantity: z.number().int().min(1).max(200),
  })
  .strict();
