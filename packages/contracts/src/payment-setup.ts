import { z } from 'zod';
import {
  EMAIL_PATTERN,
  PHONE_PATTERN,
  sanitizeEmail,
  sanitizePhone,
  sanitizeRequiredText,
  sanitizeText,
} from './sanitize.js';

const NG_ACCOUNT = /^\d{10}$/;

function requiredName(raw: unknown, field: string, ctx: z.RefinementCtx, max: number): string | null {
  try {
    return sanitizeRequiredText(raw == null ? null : String(raw), max);
  } catch {
    ctx.addIssue({ code: 'custom', path: [field], message: `${field} is required` });
    return null;
  }
}

function requiredAccount(raw: unknown, field: string, ctx: z.RefinementCtx): string | null {
  const digits = String(raw ?? '')
    .replace(/\D/g, '')
    .slice(0, 10);
  if (!NG_ACCOUNT.test(digits)) {
    ctx.addIssue({
      code: 'custom',
      path: [field],
      message: 'Nigerian account numbers are exactly 10 digits',
    });
    return null;
  }
  return digits;
}

/** OpenAPI-friendly bank transfer details. */
export const PaymentSetupBankObjectSchema = z
  .object({
    bankName: z.string().min(1).max(120),
    accountName: z.string().min(1).max(160),
    accountNumber: z.string().min(10).max(20),
    showToParents: z.boolean().optional(),
  })
  .strict();

export const PaymentSetupBankSchema = PaymentSetupBankObjectSchema.superRefine((raw, ctx) => {
  requiredName(raw.bankName, 'bankName', ctx, 120);
  requiredName(raw.accountName, 'accountName', ctx, 160);
  requiredAccount(raw.accountNumber, 'accountNumber', ctx);
});

/** OpenAPI-friendly assisted Paystack setup request. */
export const PaymentSetupRequestObjectSchema = z
  .object({
    businessName: z.string().min(1).max(160),
    requestBank: z.string().min(1).max(120),
    requestAccountNumber: z.string().min(10).max(20),
    requestAccountName: z.string().min(1).max(160),
    financeContact: z.string().min(1).max(160),
    contactEmail: z.string().min(3).max(254),
    contactPhone: z.string().min(6).max(40),
    bankName: z.string().min(1).max(120).optional(),
    accountName: z.string().min(1).max(160).optional(),
    accountNumber: z.string().min(10).max(20).optional(),
    showToParents: z.boolean().optional(),
  })
  .strict();

export const PaymentSetupRequestSchema = PaymentSetupRequestObjectSchema.superRefine((raw, ctx) => {
  requiredName(raw.businessName, 'businessName', ctx, 160);
  requiredName(raw.requestBank, 'requestBank', ctx, 120);
  requiredAccount(raw.requestAccountNumber, 'requestAccountNumber', ctx);
  requiredName(raw.requestAccountName, 'requestAccountName', ctx, 160);
  requiredName(raw.financeContact, 'financeContact', ctx, 160);
  const email = sanitizeEmail(raw.contactEmail);
  if (!email || !EMAIL_PATTERN.test(email)) {
    ctx.addIssue({ code: 'custom', path: ['contactEmail'], message: 'Valid contact email is required' });
  }
  const phone = sanitizePhone(raw.contactPhone);
  if (!phone || !PHONE_PATTERN.test(phone)) {
    ctx.addIssue({ code: 'custom', path: ['contactPhone'], message: 'Valid contact phone is required' });
  }
  if (raw.bankName != null) requiredName(raw.bankName, 'bankName', ctx, 120);
  if (raw.accountName != null) requiredName(raw.accountName, 'accountName', ctx, 160);
  if (raw.accountNumber != null) requiredAccount(raw.accountNumber, 'accountNumber', ctx);
});

export const PaymentSetupActObjectSchema = z
  .object({
    status: z.enum(['submitted', 'acknowledged', 'in_progress', 'completed', 'declined']),
    operatorNotes: z.string().max(2000).optional(),
  })
  .strict();

export const PaymentSetupActSchema = PaymentSetupActObjectSchema.superRefine((raw, ctx) => {
  if (raw.operatorNotes != null && raw.operatorNotes !== '') {
    const notes = sanitizeText(raw.operatorNotes, 2000);
    if (!notes) {
      ctx.addIssue({ code: 'custom', path: ['operatorNotes'], message: 'Notes are empty after sanitise' });
    }
  }
});

export type PaymentSetupBank = z.infer<typeof PaymentSetupBankObjectSchema>;
export type PaymentSetupRequest = z.infer<typeof PaymentSetupRequestObjectSchema>;
export type PaymentSetupAct = z.infer<typeof PaymentSetupActObjectSchema>;
