import { z } from 'zod';

export const ChartAccountTypeSchema = z.enum(['asset', 'liability', 'equity', 'income', 'expense']);

export const ChartAccountCreateSchema = z
  .object({
    code: z.string().trim().min(3).max(16),
    name: z.string().trim().min(3).max(80),
    type: ChartAccountTypeSchema,
    parentId: z.string().uuid().optional().nullable(),
  })
  .strict();

export const ChartAccountPatchSchema = z
  .object({
    name: z.string().trim().min(3).max(80).optional(),
    parentId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const AccountingPeriodReopenSchema = z
  .object({
    reason: z.string().trim().min(8).max(400),
  })
  .strict();

export const CashbookCreateSchema = z
  .object({
    academicTermId: z.string().uuid(),
    accountCode: z.string().trim().min(3).max(16).optional(),
    statementRef: z.string().trim().min(3).max(80),
    statementClosingKobo: z.number().int().nonnegative().max(100_000_000_000),
  })
  .strict();

export const CashbookReviewSchema = z
  .object({
    decision: z.enum(['reviewed', 'rejected']),
    reviewNote: z.string().trim().min(3).max(400),
  })
  .strict();

export const DeletionRequestCreateSchema = z
  .object({
    requestKind: z.enum(['own_login', 'linked_child', 'staff_record']),
    subjectNote: z.string().trim().min(8).max(400),
  })
  .strict();

export const DeletionRequestReviewSchema = z
  .object({
    decision: z.enum(['recorded', 'declined']),
    reviewNote: z.string().trim().min(3).max(400),
  })
  .strict();


const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const kobo = z.number().int().nonnegative().max(100_000_000_000);
const positiveKobo = z.number().int().positive().max(100_000_000_000);

export const FeeCategoryCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(400).optional().nullable(),
  })
  .strict();

export const FeeCatalogItemCreateSchema = z
  .object({
    categoryId: uuid,
    name: z.string().trim().min(1).max(160),
    amountKobo: kobo,
    gradeLevelId: uuid.optional().nullable(),
    classArmId: uuid.optional().nullable(),
    academicYearId: uuid.optional().nullable(),
    academicTermId: uuid.optional().nullable(),
  })
  .strict();

export const ChargeCreateSchema = z
  .object({
    studentId: uuid,
    academicYearId: uuid,
    academicTermId: uuid,
    classGroupId: uuid,
    name: z.string().trim().min(1).max(160),
    amountKobo: positiveKobo,
  })
  .strict();

export const DiscountRuleCreateSchema = z
  .object({
    studentId: uuid,
    targetKind: z.enum(['category', 'item']),
    feeCategoryId: uuid.optional().nullable(),
    feeCatalogItemId: uuid.optional().nullable(),
    kind: z.enum(['fixed', 'percent', 'waiver']),
    basisValue: z.number().int().positive().max(100_000_000_000).optional(),
    durationKind: z.enum(['term', 'session', 'lifetime']),
    academicYearId: uuid.optional().nullable(),
    academicTermId: uuid.optional().nullable(),
    reason: z.string().trim().min(3).max(500),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.kind !== 'waiver' && val.basisValue == null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'basisValue required', path: ['basisValue'] });
    }
    if (val.kind === 'percent' && (val.basisValue == null || val.basisValue < 1 || val.basisValue > 100)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'percent must be 1–100', path: ['basisValue'] });
    }
    if (val.targetKind === 'category' && !val.feeCategoryId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'feeCategoryId required', path: ['feeCategoryId'] });
    }
    if (val.targetKind === 'item' && !val.feeCatalogItemId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'feeCatalogItemId required', path: ['feeCatalogItemId'] });
    }
    if (val.durationKind === 'term' && (!val.academicYearId || !val.academicTermId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'year and term required', path: ['academicTermId'] });
    }
    if (val.durationKind === 'session' && !val.academicYearId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'year required', path: ['academicYearId'] });
    }
  });

export const ExpenseCategoryCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
  })
  .strict();

export const ExpenseCreateSchema = z
  .object({
    categoryId: uuid,
    amountKobo: positiveKobo,
    incurredOn: isoDate,
    description: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const CatalogGenerateSchema = z
  .object({
    academicYearId: uuid,
    academicTermId: uuid,
    classGroupId: uuid,
    dueOn: isoDate.optional().nullable(),
  })
  .strict();

export const CatalogPreviewSchema = CatalogGenerateSchema;

export const LedgerTermQuerySchema = z
  .object({
    academicYearId: uuid,
    academicTermId: uuid,
  })
  .strict();

export const LedgerTermIdSchema = z
  .object({
    academicTermId: uuid,
  })
  .strict();

export const LedgerChargeQuerySchema = z
  .object({
    academicTermId: uuid,
    classGroupId: uuid,
  })
  .strict();

export const FinanceHoldCreateSchema = z
  .object({
    studentId: uuid,
    scope: z.enum(['portal', 'results', 'enrolment', 'all']),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const PayrollTransferSchema = z
  .object({
    transferReference: z.string().trim().min(3).max(80),
  })
  .strict();
