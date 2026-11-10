import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();

export const StoreSettingsPatchSchema = z
  .object({
    parentPriceList: z.boolean(),
  })
  .strict();

export const StoreCategoryCreateSchema = z
  .object({
    kind: z.enum(['item', 'asset']),
    name: z.string().trim().min(1).max(80),
  })
  .strict();

export const StoreItemCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    categoryId: uuid,
    code: z.string().trim().min(1).max(40).optional(),
    unit: z.string().trim().min(1).max(40).optional(),
    reorderQty: z.number().int().min(0).max(10_000_000).optional(),
    sellingPriceKobo: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
    sizes: z.string().trim().max(500).optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const StoreItemPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    categoryId: uuid.optional(),
    code: z.string().trim().min(1).max(40).nullable().optional(),
    unit: z.string().trim().min(1).max(40).optional(),
    reorderQty: z.number().int().min(0).max(10_000_000).optional(),
    sellingPriceKobo: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const StoreSizeCreateSchema = z
  .object({
    sizeLabel: z.string().trim().min(1).max(80),
  })
  .strict();

export const StoreSizePatchSchema = z
  .object({
    sellingPriceKobo: z.number().int().min(0).max(100_000_000_000).nullable(),
  })
  .strict();

export const StoreReceiveSchema = z
  .object({
    sizeId: uuid,
    qty: z.number().int().min(1).max(10_000_000),
    unitCostKobo: z.number().int().min(0).max(100_000_000_000).optional(),
    supplier: z.string().trim().max(160).optional(),
    deliveryNote: z.string().trim().max(80).optional(),
  })
  .strict();

export const StoreIssueSchema = z
  .object({
    sizeId: uuid,
    qty: z.number().int().min(1).max(10_000_000),
    issuedTo: z.enum(['student', 'staff', 'department']),
    studentId: uuid.optional(),
    staffAccountId: uuid.optional(),
    classGroupId: uuid.optional(),
    departmentLabel: z.string().trim().min(1).max(160).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const StoreSellSchema = z
  .object({
    sizeId: uuid,
    qty: z.number().int().min(1).max(10_000_000),
    studentId: uuid,
    receiptNo: z.string().trim().max(80).optional(),
  })
  .strict();

export const StoreReturnSchema = z
  .object({
    sizeId: uuid,
    qty: z.number().int().min(1).max(10_000_000),
    returnedBy: z.enum(['student', 'staff', 'department']),
    studentId: uuid.optional(),
    staffAccountId: uuid.optional(),
    classGroupId: uuid.optional(),
    departmentLabel: z.string().trim().min(1).max(160).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const StoreWriteOffSchema = z
  .object({
    sizeId: uuid,
    qty: z.number().int().min(1).max(10_000_000),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

export const StoreCountLinePatchSchema = z
  .object({
    lineId: uuid,
    physicalQty: z.number().int().min(0).max(10_000_000).nullable(),
    comment: z.string().trim().max(500).optional(),
  })
  .strict();

export const StoreCountLinesPatchSchema = z
  .object({
    lines: z.array(StoreCountLinePatchSchema).min(1).max(500),
  })
  .strict();

export const StoreLocationCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    code: z.string().trim().min(1).max(20),
  })
  .strict();

const storeLine = z
  .object({
    itemId: uuid,
    sizeId: uuid,
    qty: z.number().int().min(1).max(10_000_000),
  })
  .strict();

export const StoreRequisitionCreateSchema = z
  .object({
    requestedFor: z.enum(['staff', 'class', 'department']),
    staffAccountId: uuid.optional(),
    classGroupId: uuid.optional(),
    departmentLabel: z.string().trim().max(160).optional(),
    locationId: uuid.optional(),
    note: z.string().trim().max(500).optional(),
    lines: z.array(storeLine).min(1).max(80),
  })
  .strict();

export const StorePackCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    lines: z.array(storeLine).min(1).max(80),
  })
  .strict();

export const StorePackIssueSchema = z
  .object({
    studentId: uuid,
    locationId: uuid.optional(),
  })
  .strict();

export const StoreAssetCreateSchema = z
  .object({
    tagNumber: z.string().trim().min(1).max(80),
    categoryId: uuid,
    description: z.string().trim().min(1).max(200),
    location: z.string().trim().max(160).optional(),
    custodianType: z.enum(['none', 'staff', 'department']),
    staffAccountId: uuid.optional(),
    departmentLabel: z.string().trim().min(1).max(160).optional(),
    condition: z.enum(['new', 'good', 'fair', 'poor', 'broken']),
    status: z.enum(['in_use', 'in_store', 'under_repair']),
    boughtOn: isoDate.optional(),
    costKobo: z.number().int().min(0).max(100_000_000_000).optional(),
    serialNumber: z.string().trim().max(80).optional(),
    supplier: z.string().trim().max(160).optional(),
  })
  .strict();

export const StoreAssetPatchSchema = z
  .object({
    description: z.string().trim().min(1).max(200).optional(),
    location: z.string().trim().max(160).optional(),
    condition: z.enum(['new', 'good', 'fair', 'poor', 'broken']).optional(),
    status: z.enum(['in_use', 'in_store', 'under_repair']).optional(),
  })
  .strict();

export const StoreAssetAllocateSchema = z
  .object({
    custodianType: z.enum(['none', 'staff', 'department']),
    staffAccountId: uuid.optional(),
    departmentLabel: z.string().trim().min(1).max(160).optional(),
    location: z.string().trim().max(160).optional(),
  })
  .strict();

export const StoreAssetDisposeSchema = z
  .object({
    reason: z.string().trim().min(2).max(400),
    disposedOn: isoDate,
    note: z.string().trim().max(800).optional(),
  })
  .strict();
