import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^\d{2}:\d{2}$/);
const uuid = z.string().uuid();

export const MedicsHealthUpsertSchema = z
  .object({
    bloodGroup: z.enum(['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).optional(),
    genotype: z.string().trim().max(40).optional(),
    allergies: z.string().trim().max(2000).optional(),
    conditions: z.string().trim().max(2000).optional(),
    medications: z.string().trim().max(2000).optional(),
    doctorName: z.string().trim().max(160).optional(),
    hospital: z.string().trim().max(160).optional(),
    insurance: z.string().trim().max(160).optional(),
    emergencyName: z.string().trim().max(160).optional(),
    emergencyPhone: z.string().trim().max(40).optional(),
    notesStaff: z.string().trim().max(4000).optional(),
    notesParent: z.string().trim().max(2000).optional(),
  })
  .strict();

export const MedicsVaccineCreateSchema = z
  .object({
    vaccineName: z.string().trim().min(1).max(120),
    givenOn: isoDate,
  })
  .strict();

export const MedicsIncidentCreateSchema = z
  .object({
    happenedOn: isoDate,
    title: z.string().trim().min(1).max(160),
    body: z.string().trim().min(1).max(4000),
    studentIds: z.array(uuid).min(1).max(40),
    witnessAccountIds: z.array(uuid).max(20).optional(),
  })
  .strict();

export const MedicsDisciplineDecideSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
  })
  .strict();

export const MedicsSickbayCreateSchema = z
  .object({
    studentId: uuid,
    visitedOn: isoDate,
    visitedAt: hhmm.optional(),
    reason: z.string().trim().min(1).max(2000),
    actionTaken: z.string().trim().max(2000).optional(),
    outcome: z.string().trim().max(2000).optional(),
    shareWithParent: z.boolean().optional(),
    sentHome: z.boolean().optional(),
    medicines: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  })
  .strict();

export const MedicsStockCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    unit: z.string().trim().min(1).max(24).optional(),
    quantity: z.number().int().min(0).max(1_000_000).optional(),
    expiryOn: isoDate.optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const MedicsStockMoveSchema = z
  .object({
    delta: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 100000),
    reason: z.string().trim().max(200).optional(),
  })
  .strict();

export const MedicsExcuseCreateSchema = z
  .object({
    studentId: uuid,
    startsOn: isoDate,
    endsOn: isoDate,
    reason: z.string().trim().min(1).max(800),
  })
  .strict();
