import { randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import { assertArmBelongsToClass } from './campuses.js';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { formatAdmissionNumber, getSchoolControlSettings } from './school-control.js';

export type AdmissionStatus =
  | 'received'
  | 'under_review'
  | 'waitlisted'
  | 'offered'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'
  | 'enrolled';

export type AdmissionDecision = 'review' | 'offer' | 'accept' | 'reject' | 'withdraw' | 'waitlist';
export type GuardianRelationship = 'parent' | 'mother' | 'father' | 'guardian' | 'other';
export type StudentStatus = 'active' | 'withdrawn' | 'inactive' | 'graduated' | 'transferred';

const RELATIONSHIPS = new Set<GuardianRelationship>([
  'parent',
  'mother',
  'father',
  'guardian',
  'other',
]);

const DECISION_FROM: Record<AdmissionDecision, AdmissionStatus[]> = {
  review: ['received'],
  waitlist: ['received', 'under_review', 'offered'],
  offer: ['received', 'under_review', 'waitlisted'],
  accept: ['offered'],
  reject: ['received', 'under_review', 'waitlisted', 'offered', 'accepted'],
  withdraw: ['received', 'under_review', 'waitlisted', 'offered', 'accepted'],
};

const DECISION_TO: Record<AdmissionDecision, AdmissionStatus> = {
  review: 'under_review',
  waitlist: 'waitlisted',
  offer: 'offered',
  accept: 'accepted',
  reject: 'rejected',
  withdraw: 'withdrawn',
};

export function nextAdmissionStatus(
  current: AdmissionStatus,
  decision: AdmissionDecision,
): AdmissionStatus {
  const allowed = DECISION_FROM[decision];
  if (!allowed) throw new TenantAccessError('DECISION_INVALID', 'Unknown decision');
  if (!allowed.includes(current)) {
    throw new TenantAccessError(
      'DECISION_INVALID',
      `Cannot ${decision} an application in status ${current}`,
    );
  }
  return DECISION_TO[decision];
}

function isoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function requireName(value: string, field: string): string {
  const t = value.trim();
  if (!t || t.length > 80) throw new TenantAccessError('STUDENT_INVALID', `${field} required`);
  return t;
}

function requireDob(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TenantAccessError('STUDENT_INVALID', 'dateOfBirth must be YYYY-MM-DD');
  }
  return value;
}

function requireEnrolmentDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TenantAccessError('ENROLMENT_INVALID', 'enrolmentStartedOn must be YYYY-MM-DD');
  }
  return value;
}

/** Align new enrolments with the academic year by default (not wall-clock insert day). */
async function resolveEnrolmentStartedOn(
  client: PoolClient,
  academicYearId: string,
  explicit?: string | null,
): Promise<string> {
  if (explicit?.trim()) return requireEnrolmentDate(explicit.trim());
  const year = await client.query<{ starts_on: Date | string }>(
    `SELECT starts_on FROM academic_years WHERE id = $1`,
    [academicYearId],
  );
  if (!year.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');
  return isoDate(year.rows[0].starts_on);
}

function requireRelationship(value: string): GuardianRelationship {
  if (!RELATIONSHIPS.has(value as GuardianRelationship)) {
    throw new TenantAccessError('GUARDIAN_INVALID', 'invalid relationship');
  }
  return value as GuardianRelationship;
}

/**
 * School-local sequential identifiers.
 * Applications stay APP-{year}-{n}. Students use Control Centre format when auto is on.
 */
export async function allocateSchoolIdentifier(
  client: PoolClient,
  kind: 'application' | 'student',
  yearKey: string,
  opts?: { classCode?: string; admissionNumber?: string },
): Promise<string> {
  const typed = opts?.admissionNumber?.trim();
  if (kind === 'student' && typed) {
    const clash = await client.query(`SELECT 1 FROM student_profiles WHERE admission_number = $1`, [
      typed,
    ]);
    if (clash.rowCount) {
      throw new TenantAccessError('ADMISSION_NUMBER_IN_USE', 'That admission number is already in use');
    }
    return typed.slice(0, 40);
  }

  if (kind === 'student') {
    const settings = await getSchoolControlSettings(client);
    if (settings.admissionAuto && settings.admissionMode === 'random') {
      for (let i = 0; i < 20; i += 1) {
        const candidate = formatAdmissionNumber(settings.admissionFormat, {
          year: yearKey,
          n: randomInt(1, 10_000),
          ...(opts?.classCode ? { classCode: opts.classCode } : {}),
        });
        const clash = await client.query(`SELECT 1 FROM student_profiles WHERE admission_number = $1`, [
          candidate,
        ]);
        if (!clash.rowCount) return candidate;
      }
      throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate identifier');
    }
    const seqKey =
      settings.admissionAuto && settings.admissionMode === 'class' && opts?.classCode
        ? `${yearKey}:${opts.classCode}`
        : yearKey;
    const n = await nextSequence(client, 'student', seqKey);
    if (settings.admissionAuto) {
      return formatAdmissionNumber(settings.admissionFormat, {
        year: yearKey,
        n,
        ...(opts?.classCode ? { classCode: opts.classCode } : {}),
      });
    }
    return `STU-${yearKey}-${String(n).padStart(4, '0')}`;
  }

  const n = await nextSequence(client, kind, yearKey);
  return `APP-${yearKey}-${String(n).padStart(4, '0')}`;
}

async function nextSequence(
  client: PoolClient,
  kind: 'application' | 'student',
  yearKey: string,
): Promise<number> {
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ($1, $2, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [kind, yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences
     SET next_value = next_value + 1
     WHERE kind = $1 AND year_key = $2
     RETURNING next_value - 1 AS n`,
    [kind, yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate identifier');
  return n;
}

async function yearKeyFor(client: PoolClient, academicYearId: string): Promise<string> {
  const year = await client.query(`SELECT starts_on FROM academic_years WHERE id = $1`, [
    academicYearId,
  ]);
  if (!year.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');
  return isoDate(year.rows[0].starts_on).slice(0, 4);
}

export interface GuardianRecord {
  id: string;
  givenName: string;
  familyName: string;
  email: string | null;
  phone: string | null;
  verificationState: string;
}

export interface AdmissionApplication {
  id: string;
  applicationNumber: string;
  academicYearId: string;
  intendedGradeLevelId: string | null;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  dateOfBirth: string;
  status: AdmissionStatus;
  decisionReason: string | null;
  studentId: string | null;
  guardian: GuardianRecord | null;
  guardianRelationship: GuardianRelationship | null;
}

export type StudentGender = 'female' | 'male' | 'other' | 'unspecified';

export type FeePaymentRisk = 'too_new' | 'low' | 'medium' | 'high' | 'critical';

export interface StudentProfile {
  id: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  dateOfBirth: string;
  status: StudentStatus;
  sourceApplicationId: string | null;
  gender: StudentGender | null;
  contactEmail: string | null;
  addressLine: string | null;
  nationality: string | null;
  religion: string | null;
  notes: string | null;
  stateOfOrigin: string | null;
  transportThisTerm: string | null;
  libraryBooksOut: string | null;
  hostelThisTerm: string | null;
  feePaymentRisk: FeePaymentRisk | null;
  customFields: Record<string, string>;
  photoDocumentId: string | null;
  withdrawalOn: string | null;
  withdrawalReason: string | null;
  graduatedOn: string | null;
  graduationNotes: string | null;
  transferOn: string | null;
  transferDestination: string | null;
  transferReason: string | null;
  /** Latest active enrolment (directory enrichment; may be null). */
  classGroupId: string | null;
  className: string | null;
  classArmId: string | null;
  classArmName: string | null;
  campusId: string | null;
  campusName: string | null;
  gradeName: string | null;
  educationStage: string | null;
  enrolledOn: string | null;
}

export interface EnrolmentClassRow {
  classGroupId: string;
  name: string;
  gradeName: string | null;
  educationStage: string | null;
  campusId: string | null;
  campusName: string | null;
  capacity: number | null;
  enrolled: number;
  status: string;
  formTeacher: string | null;
}

export interface EnrolmentBoard {
  yearId: string | null;
  yearName: string | null;
  termName: string | null;
  enrolled: number;
  newThisTerm: number;
  capacityPercent: number | null;
  activeClasses: number;
  transferredThisTerm: number;
  byStage: Array<{ stage: string; count: number }>;
  byClass: EnrolmentClassRow[];
  byStatus: Array<{ status: string; count: number }>;
}

/** Filled seats divided by classes that have a capacity. Null when no seats are set. */
export function enrolmentCapacityPercent(filled: number, seats: number): number | null {
  if (!Number.isFinite(filled) || !Number.isFinite(seats) || seats <= 0) return null;
  return Math.round((filled / seats) * 1000) / 10;
}

export interface StudentEnrolment {
  id: string;
  studentId: string;
  academicYearId: string;
  classGroupId: string;
  classArmId: string | null;
  status: string;
  startedOn: string;
  endedOn: string | null;
}

export interface GuardianLink {
  id: string;
  studentId: string;
  guardianId: string;
  relationship: GuardianRelationship;
  guardian: GuardianRecord;
}

function mapGuardian(r: {
  id: string;
  given_name: string;
  family_name: string;
  email: string | null;
  phone: string | null;
  verification_state: string;
}): GuardianRecord {
  return {
    id: r.id,
    givenName: r.given_name,
    familyName: r.family_name,
    email: r.email,
    phone: r.phone,
    verificationState: r.verification_state,
  };
}

function mapApplication(
  r: Record<string, unknown>,
  guardian: GuardianRecord | null,
): AdmissionApplication {
  return {
    id: String(r.id),
    applicationNumber: String(r.application_number),
    academicYearId: String(r.academic_year_id),
    intendedGradeLevelId: r.intended_grade_level_id ? String(r.intended_grade_level_id) : null,
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    preferredName: r.preferred_name ? String(r.preferred_name) : null,
    dateOfBirth: isoDate(r.date_of_birth as Date | string),
    status: r.status as AdmissionStatus,
    decisionReason: r.decision_reason ? String(r.decision_reason) : null,
    studentId: r.student_id ? String(r.student_id) : null,
    guardian,
    guardianRelationship: r.guardian_relationship
      ? (r.guardian_relationship as GuardianRelationship)
      : null,
  };
}

async function loadGuardian(client: PoolClient, id: string | null): Promise<GuardianRecord | null> {
  if (!id) return null;
  const g = await client.query(`SELECT * FROM guardians WHERE id = $1`, [id]);
  return g.rows[0] ? mapGuardian(g.rows[0]) : null;
}

export async function upsertGuardian(
  client: PoolClient,
  accountId: string,
  input: {
    givenName: string;
    familyName: string;
    email?: string | null;
    phone?: string | null;
  },
): Promise<GuardianRecord> {
  const givenName = requireName(input.givenName, 'guardian givenName');
  const familyName = requireName(input.familyName, 'guardian familyName');
  const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;
  const phone = input.phone?.trim() ? input.phone.trim() : null;
  if (email) {
    const existing = await client.query(`SELECT * FROM guardians WHERE lower(email) = $1`, [email]);
    if (existing.rows[0]) {
      await client.query(
        `UPDATE guardians SET given_name = $2, family_name = $3, phone = COALESCE($4, phone)
         WHERE id = $1`,
        [existing.rows[0].id, givenName, familyName, phone],
      );
      const g = await client.query(`SELECT * FROM guardians WHERE id = $1`, [existing.rows[0].id]);
      return mapGuardian(g.rows[0]);
    }
  }
  const id = newId();
  await client.query(
    `INSERT INTO guardians (id, given_name, family_name, email, phone, created_by)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, givenName, familyName, email, phone, accountId],
  );
  const g = await client.query(`SELECT * FROM guardians WHERE id = $1`, [id]);
  return mapGuardian(g.rows[0]);
}

export const ADMISSION_STATUSES: readonly AdmissionStatus[] = [
  'received',
  'under_review',
  'waitlisted',
  'offered',
  'accepted',
  'enrolled',
  'rejected',
  'withdrawn',
] as const;

export type AdmissionPipelineSummary = {
  total: number;
  byStatus: Record<AdmissionStatus, number>;
  /** Applications still moving through the funnel (not terminal). */
  inPipeline: number;
  /** Offers waiting on guardian/school acceptance. */
  awaitingAcceptance: number;
  /** Accepted but not yet enrolled. */
  readyToEnrol: number;
};

/** Live school-local counts by admission status (tenant DB). */
export async function getAdmissionPipelineSummary(
  client: PoolClient,
  filter: { academicYearId?: string } = {},
): Promise<AdmissionPipelineSummary> {
  const params: unknown[] = [];
  let where = '';
  if (filter.academicYearId) {
    params.push(filter.academicYearId);
    where = `WHERE academic_year_id = $1`;
  }
  const result = await client.query<{ status: string; c: number }>(
    `SELECT status, count(*)::int AS c
     FROM admission_applications
     ${where}
     GROUP BY status`,
    params,
  );
  const byStatus = Object.fromEntries(
    ADMISSION_STATUSES.map((s) => [s, 0]),
  ) as Record<AdmissionStatus, number>;
  let total = 0;
  for (const row of result.rows) {
    const status = row.status as AdmissionStatus;
    if (!(status in byStatus)) continue;
    byStatus[status] = Number(row.c) || 0;
    total += byStatus[status];
  }
  return {
    total,
    byStatus,
    inPipeline:
      byStatus.received +
      byStatus.under_review +
      byStatus.waitlisted +
      byStatus.offered +
      byStatus.accepted,
    awaitingAcceptance: byStatus.offered,
    readyToEnrol: byStatus.accepted,
  };
}

export async function listApplications(
  client: PoolClient,
  filter: {
    status?: AdmissionStatus;
    academicYearId?: string;
    q?: string;
    limit?: number;
    offset?: number;
  } = {},
): Promise<{ applications: AdmissionApplication[]; total: number; limit: number; offset: number }> {
  const limit = Math.min(Math.max(filter.limit ?? 25, 1), 100);
  const offset = Math.max(filter.offset ?? 0, 0);
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.status) {
    params.push(filter.status);
    clauses.push(`a.status = $${params.length}`);
  }
  if (filter.academicYearId) {
    params.push(filter.academicYearId);
    clauses.push(`a.academic_year_id = $${params.length}`);
  }
  if (filter.q?.trim()) {
    params.push(`%${filter.q.trim().toLowerCase()}%`);
    clauses.push(
      `(lower(a.given_name) LIKE $${params.length} OR lower(a.family_name) LIKE $${params.length} OR lower(a.application_number) LIKE $${params.length})`,
    );
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const count = await client.query(
    `SELECT count(*)::int AS c FROM admission_applications a ${where}`,
    params,
  );
  params.push(limit, offset);
  const result = await client.query(
    `SELECT a.* FROM admission_applications a ${where}
     ORDER BY a.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  const applications: AdmissionApplication[] = [];
  for (const row of result.rows) {
    applications.push(mapApplication(row, await loadGuardian(client, row.guardian_id)));
  }
  return { applications, total: count.rows[0]?.c ?? 0, limit, offset };
}

export async function getApplication(
  client: PoolClient,
  applicationId: string,
): Promise<AdmissionApplication> {
  const result = await client.query(`SELECT * FROM admission_applications WHERE id = $1`, [
    applicationId,
  ]);
  if (!result.rows[0]) throw new TenantAccessError('APPLICATION_NOT_FOUND', 'Not found');
  const row = result.rows[0];
  return mapApplication(row, await loadGuardian(client, row.guardian_id));
}

export async function createApplication(
  client: PoolClient,
  accountId: string,
  input: {
    academicYearId: string;
    intendedGradeLevelId?: string | null;
    givenName: string;
    familyName: string;
    preferredName?: string | null;
    dateOfBirth: string;
    guardian: {
      givenName: string;
      familyName: string;
      relationship: string;
      email?: string | null;
      phone?: string | null;
    };
  },
): Promise<AdmissionApplication> {
  const givenName = requireName(input.givenName, 'givenName');
  const familyName = requireName(input.familyName, 'familyName');
  const dateOfBirth = requireDob(input.dateOfBirth);
  const relationship = requireRelationship(input.guardian.relationship);
  const year = await client.query(`SELECT id FROM academic_years WHERE id = $1`, [
    input.academicYearId,
  ]);
  if (!year.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');
  if (input.intendedGradeLevelId) {
    const grade = await client.query(`SELECT id FROM grade_levels WHERE id = $1`, [
      input.intendedGradeLevelId,
    ]);
    if (!grade.rows[0]) throw new TenantAccessError('GRADE_NOT_FOUND', 'grade level not found');
  }
  const guardian = await upsertGuardian(client, accountId, input.guardian);
  const yk = await yearKeyFor(client, input.academicYearId);
  const applicationNumber = await allocateSchoolIdentifier(client, 'application', yk);
  const id = newId();
  try {
    await client.query(
      `INSERT INTO admission_applications (
         id, application_number, academic_year_id, intended_grade_level_id,
         given_name, family_name, preferred_name, date_of_birth, guardian_id,
         guardian_relationship, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        id,
        applicationNumber,
        input.academicYearId,
        input.intendedGradeLevelId ?? null,
        givenName,
        familyName,
        input.preferredName?.trim() || null,
        dateOfBirth,
        guardian.id,
        relationship,
        accountId,
      ],
    );
  } catch {
    throw new TenantAccessError(
      'APPLICATION_DUPLICATE',
      'An open application already exists for this child in this year',
    );
  }
  return getApplication(client, id);
}

export async function updateApplication(
  client: PoolClient,
  applicationId: string,
  patch: {
    givenName?: string;
    familyName?: string;
    preferredName?: string | null;
    dateOfBirth?: string;
    intendedGradeLevelId?: string | null;
  },
): Promise<AdmissionApplication> {
  const existing = await getApplication(client, applicationId);
  if (!['received', 'under_review'].includes(existing.status)) {
    throw new TenantAccessError(
      'APPLICATION_LOCKED',
      'Only received/under_review applications can be edited',
    );
  }
  const givenName =
    patch.givenName !== undefined ? requireName(patch.givenName, 'givenName') : existing.givenName;
  const familyName =
    patch.familyName !== undefined
      ? requireName(patch.familyName, 'familyName')
      : existing.familyName;
  const dateOfBirth =
    patch.dateOfBirth !== undefined ? requireDob(patch.dateOfBirth) : existing.dateOfBirth;
  const preferredName =
    patch.preferredName !== undefined
      ? patch.preferredName?.trim() || null
      : existing.preferredName;
  const gradeId =
    patch.intendedGradeLevelId !== undefined
      ? patch.intendedGradeLevelId
      : existing.intendedGradeLevelId;
  try {
    await client.query(
      `UPDATE admission_applications
       SET given_name = $2, family_name = $3, preferred_name = $4, date_of_birth = $5::date,
           intended_grade_level_id = $6, updated_at = now()
       WHERE id = $1`,
      [applicationId, givenName, familyName, preferredName, dateOfBirth, gradeId],
    );
  } catch {
    throw new TenantAccessError(
      'APPLICATION_DUPLICATE',
      'Update would duplicate an open application',
    );
  }
  return getApplication(client, applicationId);
}

export async function decideApplication(
  client: PoolClient,
  accountId: string,
  applicationId: string,
  decision: AdmissionDecision,
  reason?: string,
): Promise<AdmissionApplication> {
  const existing = await getApplication(client, applicationId);
  const next = nextAdmissionStatus(existing.status, decision);
  await client.query(
    `UPDATE admission_applications
     SET status = $2, decision_reason = $3, decided_at = now(), decided_by = $4, updated_at = now()
     WHERE id = $1`,
    [applicationId, next, reason?.trim() || null, accountId],
  );
  return getApplication(client, applicationId);
}

function mapCustomFields(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(k).trim().slice(0, 40);
    if (!key) continue;
    out[key] = String(v ?? '').slice(0, 200);
  }
  return out;
}

function normalizeFeePaymentRisk(raw: unknown): FeePaymentRisk | null {
  if (raw == null || raw === '') return null;
  const v = String(raw).trim().toLowerCase();
  if (['too_new', 'low', 'medium', 'high', 'critical'].includes(v)) return v as FeePaymentRisk;
  throw new TenantAccessError('STUDENT_FEE_RISK_INVALID', 'Invalid fee payment risk value');
}

function optionalTrimmed(raw: string | null, max: number): string | null {
  if (raw == null) return null;
  const t = String(raw).trim();
  return t ? t.slice(0, max) : null;
}

function mapStudent(r: Record<string, unknown>): StudentProfile {
  return {
    id: String(r.id),
    admissionNumber: String(r.admission_number),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    preferredName: r.preferred_name ? String(r.preferred_name) : null,
    dateOfBirth: isoDate(r.date_of_birth as Date | string),
    status: r.status as StudentStatus,
    sourceApplicationId: r.source_application_id ? String(r.source_application_id) : null,
    gender: r.gender ? (String(r.gender) as StudentGender) : null,
    contactEmail: r.contact_email ? String(r.contact_email) : null,
    addressLine: r.address_line ? String(r.address_line) : null,
    nationality: r.nationality ? String(r.nationality) : null,
    religion: r.religion ? String(r.religion) : null,
    notes: r.notes ? String(r.notes) : null,
    stateOfOrigin: r.state_of_origin ? String(r.state_of_origin) : null,
    transportThisTerm: r.transport_this_term ? String(r.transport_this_term) : null,
    libraryBooksOut: r.library_books_out ? String(r.library_books_out) : null,
    hostelThisTerm: r.hostel_this_term ? String(r.hostel_this_term) : null,
    feePaymentRisk: r.fee_payment_risk
      ? (String(r.fee_payment_risk) as FeePaymentRisk)
      : null,
    customFields: mapCustomFields(r.custom_fields),
    photoDocumentId: r.photo_document_id ? String(r.photo_document_id) : null,
    withdrawalOn: r.withdrawal_on ? isoDate(r.withdrawal_on as Date | string) : null,
    withdrawalReason: r.withdrawal_reason ? String(r.withdrawal_reason) : null,
    graduatedOn: r.graduated_on ? isoDate(r.graduated_on as Date | string) : null,
    graduationNotes: r.graduation_notes ? String(r.graduation_notes) : null,
    transferOn: r.transfer_on ? isoDate(r.transfer_on as Date | string) : null,
    transferDestination: r.transfer_destination ? String(r.transfer_destination) : null,
    transferReason: r.transfer_reason ? String(r.transfer_reason) : null,
    classGroupId: r.class_group_id ? String(r.class_group_id) : null,
    className: r.class_name ? String(r.class_name) : null,
    classArmId: r.class_arm_id ? String(r.class_arm_id) : null,
    classArmName: r.class_arm_name ? String(r.class_arm_name) : null,
    campusId: r.campus_id ? String(r.campus_id) : null,
    campusName: r.campus_name ? String(r.campus_name) : null,
    gradeName: r.grade_name ? String(r.grade_name) : null,
    educationStage: r.education_stage ? String(r.education_stage) : null,
    enrolledOn: r.enrolled_on ? isoDate(r.enrolled_on as Date | string) : null,
  };
}

const STUDENT_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireFilterId(raw: string, label: string): string {
  const id = raw.trim();
  if (!STUDENT_UUID.test(id)) {
    throw new TenantAccessError('STUDENT_INVALID', `${label} is not a valid id`);
  }
  return id;
}

function normalizeGender(raw: string | null | undefined): StudentGender | null {
  if (raw == null || raw === '') return null;
  const g = String(raw).trim().toLowerCase();
  if (['female', 'male', 'other', 'unspecified'].includes(g)) return g as StudentGender;
  throw new TenantAccessError('STUDENT_GENDER_INVALID', 'Invalid gender value');
}

export async function listStudents(
  client: PoolClient,
  filter: {
    q?: string;
    status?: StudentStatus;
    classGroupId?: string;
    classArmId?: string;
    gradeLevelId?: string;
    campusId?: string;
    sort?: 'name' | 'admission' | 'enrolled';
    limit?: number;
    offset?: number;
  } = {},
): Promise<{ students: StudentProfile[]; total: number; limit: number; offset: number }> {
  const limit = Math.min(Math.max(filter.limit ?? 25, 1), 100);
  const offset = Math.max(filter.offset ?? 0, 0);
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.status) {
    if (!['active', 'withdrawn', 'inactive', 'graduated', 'transferred'].includes(filter.status)) {
      throw new TenantAccessError('STUDENT_INVALID', 'Unknown student status');
    }
    params.push(filter.status);
    clauses.push(`s.status = $${params.length}`);
  }
  if (filter.classGroupId) {
    params.push(requireFilterId(filter.classGroupId, 'classGroupId'));
    clauses.push(`e.class_group_id = $${params.length}`);
  }
  if (filter.classArmId) {
    params.push(requireFilterId(filter.classArmId, 'classArmId'));
    clauses.push(`e.class_arm_id = $${params.length}`);
  }
  if (filter.gradeLevelId) {
    params.push(requireFilterId(filter.gradeLevelId, 'gradeLevelId'));
    clauses.push(`cg.grade_level_id = $${params.length}`);
  }
  if (filter.campusId) {
    params.push(requireFilterId(filter.campusId, 'campusId'));
    clauses.push(`cg.campus_id = $${params.length}`);
  }
  if (filter.q?.trim()) {
    const tokens = filter.q
      .trim()
      .slice(0, 80)
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 0)
      .slice(0, 6);
    for (const token of tokens) {
      const escaped = token.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
      params.push(`%${escaped}%`);
      const i = params.length;
      clauses.push(
        `(lower(s.given_name) LIKE $${i} ESCAPE '\\' OR lower(s.family_name) LIKE $${i} ESCAPE '\\' OR lower(s.admission_number) LIKE $${i} ESCAPE '\\' OR lower(s.given_name || ' ' || s.family_name) LIKE $${i} ESCAPE '\\' OR lower(s.family_name || ' ' || s.given_name) LIKE $${i} ESCAPE '\\')`,
      );
    }
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const order =
    filter.sort === 'admission'
      ? 's.admission_number ASC'
      : filter.sort === 'enrolled'
        ? 'e.started_on DESC NULLS LAST, s.family_name ASC'
        : 's.family_name ASC, s.given_name ASC';

  const fromSql = `
    FROM student_profiles s
    LEFT JOIN LATERAL (
      SELECT se.class_group_id, se.class_arm_id, se.started_on
      FROM student_enrolments se
      WHERE se.student_id = s.id AND se.status = 'enrolled'
      ORDER BY se.started_on DESC
      LIMIT 1
    ) e ON true
    LEFT JOIN class_groups cg ON cg.id = e.class_group_id
    LEFT JOIN class_arms arm ON arm.id = e.class_arm_id
    LEFT JOIN campuses camp ON camp.id = cg.campus_id
    LEFT JOIN grade_levels gl ON gl.id = cg.grade_level_id
  `;

  const count = await client.query(
    `SELECT count(*)::int AS c ${fromSql} ${where}`,
    params,
  );
  params.push(limit, offset);
  const result = await client.query(
    `SELECT s.*, e.class_group_id, e.class_arm_id, e.started_on AS enrolled_on, cg.name AS class_name,
            arm.name AS class_arm_name, cg.campus_id, camp.name AS campus_name,
            gl.display_name AS grade_name, gl.education_stage
     ${fromSql}
     ${where}
     ORDER BY ${order}
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    students: result.rows.map(mapStudent),
    total: count.rows[0]?.c ?? 0,
    limit,
    offset,
  };
}

/** Live enrolment figures for the current academic year. Counts come from stored pupils and classes. */
export async function loadEnrolmentBoard(client: PoolClient): Promise<EnrolmentBoard> {
  const todayRow = await client.query(
    `SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Lagos')::date AS today`,
  );
  const today = todayRow.rows[0]?.today;
  const year = await client.query(
    `SELECT id, name FROM academic_years WHERE is_current = true ORDER BY starts_on DESC LIMIT 1`,
  );
  const yearId = year.rows[0] ? String(year.rows[0].id) : null;
  const yearName = year.rows[0] ? String(year.rows[0].name) : null;
  const term = await client.query(
    `SELECT name, starts_on, ends_on FROM academic_terms
     WHERE $1::date BETWEEN starts_on AND ends_on
     ORDER BY starts_on DESC LIMIT 1`,
    [today],
  );
  const termName = term.rows[0] ? String(term.rows[0].name) : null;
  const termStart = term.rows[0]?.starts_on ?? null;
  const termEnd = term.rows[0]?.ends_on ?? null;

  const enrolled = await client.query(
    `SELECT count(*)::int AS c FROM student_profiles WHERE status = 'active'`,
  );
  const newThisTerm =
    termStart && termEnd
      ? await client.query(
          `SELECT count(*)::int AS c FROM student_profiles
           WHERE status = 'active'
             AND (created_at AT TIME ZONE 'Africa/Lagos')::date BETWEEN $1::date AND $2::date`,
          [termStart, termEnd],
        )
      : { rows: [{ c: 0 }] };
  const transferred =
    termStart && termEnd
      ? await client.query(
          `SELECT count(*)::int AS c FROM student_profiles
           WHERE status = 'transferred'
             AND transfer_on BETWEEN $1::date AND $2::date`,
          [termStart, termEnd],
        )
      : { rows: [{ c: 0 }] };
  const activeClasses = yearId
    ? await client.query(
        `SELECT count(*)::int AS c FROM class_groups
         WHERE academic_year_id = $1 AND status = 'active'`,
        [yearId],
      )
    : { rows: [{ c: 0 }] };
  const seats = yearId
    ? await client.query(
        `SELECT COALESCE(sum(sub.enrolled), 0)::int AS filled,
                COALESCE(sum(sub.capacity), 0)::int AS seats
         FROM (
           SELECT c.capacity,
                  (SELECT count(*)::int FROM student_enrolments e
                   WHERE e.class_group_id = c.id
                     AND e.academic_year_id = c.academic_year_id
                     AND e.status = 'enrolled') AS enrolled
           FROM class_groups c
           WHERE c.academic_year_id = $1 AND c.status = 'active' AND c.capacity IS NOT NULL
         ) sub`,
        [yearId],
      )
    : { rows: [{ filled: 0, seats: 0 }] };
  const stages = yearId
    ? await client.query(
        `SELECT COALESCE(g.education_stage, 'OTHER') AS stage, count(e.id)::int AS c
         FROM student_enrolments e
         JOIN class_groups c ON c.id = e.class_group_id
         LEFT JOIN grade_levels g ON g.id = c.grade_level_id
         WHERE e.status = 'enrolled' AND e.academic_year_id = $1
         GROUP BY 1`,
        [yearId],
      )
    : { rows: [] };
  const statuses = await client.query(
    `SELECT status, count(*)::int AS c FROM student_profiles GROUP BY status`,
  );
  const classes = yearId
    ? await client.query(
        `SELECT c.id, c.name, c.capacity, c.status, c.campus_id,
                g.display_name AS grade_name, g.education_stage,
                camp.name AS campus_name,
                (SELECT count(*)::int FROM student_enrolments e
                 WHERE e.class_group_id = c.id AND e.status = 'enrolled'
                   AND e.academic_year_id = c.academic_year_id) AS enrolled,
                (SELECT sp.given_name || ' ' || sp.family_name
                 FROM form_teacher_assignments f
                 JOIN staff_profiles sp ON sp.id = f.staff_profile_id
                 WHERE f.class_group_id = c.id AND f.status = 'active'
                 LIMIT 1) AS form_teacher
         FROM class_groups c
         LEFT JOIN grade_levels g ON g.id = c.grade_level_id
         LEFT JOIN campuses camp ON camp.id = c.campus_id
         WHERE c.academic_year_id = $1
         ORDER BY COALESCE(g.sequence_no, 2147483647), c.name`,
        [yearId],
      )
    : { rows: [] };

  const stageOrder = ['KG', 'PRIMARY', 'JSS', 'SSS', 'OTHER'];
  const stageMap = new Map(stages.rows.map((r) => [String(r.stage), Number(r.c)]));
  return {
    yearId,
    yearName,
    termName,
    enrolled: Number(enrolled.rows[0]?.c ?? 0),
    newThisTerm: Number(newThisTerm.rows[0]?.c ?? 0),
    capacityPercent: enrolmentCapacityPercent(
      Number(seats.rows[0]?.filled ?? 0),
      Number(seats.rows[0]?.seats ?? 0),
    ),
    activeClasses: Number(activeClasses.rows[0]?.c ?? 0),
    transferredThisTerm: Number(transferred.rows[0]?.c ?? 0),
    byStage: stageOrder.map((stage) => ({ stage, count: stageMap.get(stage) ?? 0 })),
    byClass: classes.rows.map((r) => ({
      classGroupId: String(r.id),
      name: String(r.name),
      gradeName: r.grade_name ? String(r.grade_name) : null,
      educationStage: r.education_stage ? String(r.education_stage) : null,
      campusId: r.campus_id ? String(r.campus_id) : null,
      campusName: r.campus_name ? String(r.campus_name) : null,
      capacity: r.capacity == null ? null : Number(r.capacity),
      enrolled: Number(r.enrolled ?? 0),
      status: String(r.status),
      formTeacher: r.form_teacher ? String(r.form_teacher) : null,
    })),
    byStatus: statuses.rows.map((r) => ({ status: String(r.status), count: Number(r.c) })),
  };
}

export async function getStudent(client: PoolClient, studentId: string): Promise<StudentProfile> {
  const result = await client.query(
    `SELECT s.*, e.class_group_id, e.class_arm_id, e.started_on AS enrolled_on, cg.name AS class_name,
            arm.name AS class_arm_name, cg.campus_id, camp.name AS campus_name,
            gl.display_name AS grade_name, gl.education_stage
     FROM student_profiles s
     LEFT JOIN LATERAL (
       SELECT se.class_group_id, se.class_arm_id, se.started_on
       FROM student_enrolments se
       WHERE se.student_id = s.id AND se.status = 'enrolled'
       ORDER BY se.started_on DESC
       LIMIT 1
     ) e ON true
     LEFT JOIN class_groups cg ON cg.id = e.class_group_id
     LEFT JOIN class_arms arm ON arm.id = e.class_arm_id
     LEFT JOIN campuses camp ON camp.id = cg.campus_id
     LEFT JOIN grade_levels gl ON gl.id = cg.grade_level_id
     WHERE s.id = $1`,
    [studentId],
  );
  if (!result.rows[0]) throw new TenantAccessError('STUDENT_NOT_FOUND', 'Not found');
  return mapStudent(result.rows[0]);
}

export async function listEnrolments(
  client: PoolClient,
  studentId: string,
): Promise<StudentEnrolment[]> {
  const result = await client.query(
    `SELECT * FROM student_enrolments WHERE student_id = $1 ORDER BY started_on DESC`,
    [studentId],
  );
  return result.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    academicYearId: r.academic_year_id,
    classGroupId: r.class_group_id,
    classArmId: r.class_arm_id == null ? null : String(r.class_arm_id),
    status: r.status,
    startedOn: isoDate(r.started_on),
    endedOn: r.ended_on ? isoDate(r.ended_on) : null,
  }));
}

export async function listGuardianLinks(
  client: PoolClient,
  studentId: string,
): Promise<GuardianLink[]> {
  const result = await client.query(
    `SELECT l.id, l.student_id, l.guardian_id, l.relationship, g.given_name, g.family_name,
            g.email, g.phone, g.verification_state
     FROM student_guardian_links l
     JOIN guardians g ON g.id = l.guardian_id
     WHERE l.student_id = $1
     ORDER BY g.family_name`,
    [studentId],
  );
  return result.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    guardianId: r.guardian_id,
    relationship: r.relationship,
    guardian: {
      id: r.guardian_id,
      givenName: r.given_name,
      familyName: r.family_name,
      email: r.email,
      phone: r.phone,
      verificationState: r.verification_state,
    },
  }));
}

export async function linkGuardian(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: {
    givenName: string;
    familyName: string;
    relationship: string;
    email?: string | null;
    phone?: string | null;
  },
): Promise<GuardianLink> {
  await getStudent(client, studentId);
  const relationship = requireRelationship(input.relationship);
  const guardian = await upsertGuardian(client, accountId, input);
  const id = newId();
  try {
    await client.query(
      `INSERT INTO student_guardian_links (id, student_id, guardian_id, relationship, created_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, studentId, guardian.id, relationship, accountId],
    );
  } catch {
    throw new TenantAccessError('GUARDIAN_DUPLICATE', 'Guardian already linked to this student');
  }
  const links = await listGuardianLinks(client, studentId);
  const created = links.find((l) => l.id === id);
  if (!created) throw new TenantAccessError('GUARDIAN_INVALID', 'link failed');
  return created;
}

export async function updateStudent(
  client: PoolClient,
  studentId: string,
  patch: {
    givenName?: string;
    familyName?: string;
    preferredName?: string | null;
    dateOfBirth?: string;
    status?: StudentStatus;
    gender?: string | null;
    contactEmail?: string | null;
    addressLine?: string | null;
    nationality?: string | null;
    religion?: string | null;
    notes?: string | null;
    stateOfOrigin?: string | null;
    transportThisTerm?: string | null;
    libraryBooksOut?: string | null;
    hostelThisTerm?: string | null;
    feePaymentRisk?: string | null;
    customFields?: Record<string, string>;
    photoDocumentId?: string | null;
  },
): Promise<StudentProfile> {
  const existing = await getStudent(client, studentId);
  if (existing.status !== 'active' && patch.status === undefined) {
    throw new TenantAccessError('STUDENT_LOCKED', 'Inactive students cannot be edited');
  }
  if (patch.status === 'active' && existing.status === 'withdrawn') {
    throw new TenantAccessError(
      'STUDENT_TRANSITION',
      'Withdrawn students cannot be reactivated here',
    );
  }
  const givenName =
    patch.givenName !== undefined ? requireName(patch.givenName, 'givenName') : existing.givenName;
  const familyName =
    patch.familyName !== undefined
      ? requireName(patch.familyName, 'familyName')
      : existing.familyName;
  const dateOfBirth =
    patch.dateOfBirth !== undefined ? requireDob(patch.dateOfBirth) : existing.dateOfBirth;
  const preferredName =
    patch.preferredName !== undefined
      ? patch.preferredName?.trim() || null
      : existing.preferredName;
  if (patch.status && !['active', 'withdrawn', 'inactive', 'graduated', 'transferred'].includes(patch.status)) {
    throw new TenantAccessError('STUDENT_TRANSITION', 'invalid student status');
  }
  if (existing.status === 'graduated' && patch.status === undefined) {
    throw new TenantAccessError('STUDENT_LOCKED', 'Graduated students cannot be edited here');
  }
  const status = patch.status ?? existing.status;
  const gender =
    patch.gender !== undefined ? normalizeGender(patch.gender) : existing.gender;
  const contactEmail =
    patch.contactEmail !== undefined
      ? patch.contactEmail?.trim().toLowerCase() || null
      : existing.contactEmail;
  const addressLine =
    patch.addressLine !== undefined
      ? patch.addressLine?.trim().slice(0, 240) || null
      : existing.addressLine;
  const nationality =
    patch.nationality !== undefined
      ? optionalTrimmed(patch.nationality, 120)
      : existing.nationality;
  const religion =
    patch.religion !== undefined ? optionalTrimmed(patch.religion, 120) : existing.religion;
  const notes = patch.notes !== undefined ? optionalTrimmed(patch.notes, 4000) : existing.notes;
  const stateOfOrigin =
    patch.stateOfOrigin !== undefined
      ? optionalTrimmed(patch.stateOfOrigin, 120)
      : existing.stateOfOrigin;
  // transport_this_term + fee_payment_risk are bursary-owned (synced from fee accounts).
  // Bio PATCH may still send them for older clients; ignore and keep derived values.
  const transportThisTerm = existing.transportThisTerm;
  const libraryBooksOut =
    patch.libraryBooksOut !== undefined
      ? optionalTrimmed(patch.libraryBooksOut, 240)
      : existing.libraryBooksOut;
  const hostelThisTerm =
    patch.hostelThisTerm !== undefined
      ? optionalTrimmed(patch.hostelThisTerm, 240)
      : existing.hostelThisTerm;
  const feePaymentRisk = existing.feePaymentRisk;
  const customFields =
    patch.customFields !== undefined
      ? mapCustomFields(patch.customFields)
      : existing.customFields;
  const photoDocumentId =
    patch.photoDocumentId !== undefined
      ? patch.photoDocumentId
      : existing.photoDocumentId;
  await client.query(
    `UPDATE student_profiles
     SET given_name = $2, family_name = $3, preferred_name = $4, date_of_birth = $5::date,
         status = $6, gender = $7, contact_email = $8, address_line = $9,
         nationality = $10, religion = $11, notes = $12, state_of_origin = $13,
         transport_this_term = $14, library_books_out = $15, hostel_this_term = $16,
         fee_payment_risk = $17,
         custom_fields = $18::jsonb, photo_document_id = $19, updated_at = now()
     WHERE id = $1`,
    [
      studentId,
      givenName,
      familyName,
      preferredName,
      dateOfBirth,
      status,
      gender,
      contactEmail,
      addressLine,
      nationality,
      religion,
      notes,
      stateOfOrigin,
      transportThisTerm,
      libraryBooksOut,
      hostelThisTerm,
      feePaymentRisk,
      JSON.stringify(customFields),
      photoDocumentId,
    ],
  );
  return getStudent(client, studentId);
}

export type StudentDirectCreateInput = {
  givenName: string;
  familyName: string;
  preferredName?: string | null;
  dateOfBirth: string;
  academicYearId: string;
  classGroupId: string;
  classArmId?: string | null;
  gender?: string | null;
  contactEmail?: string | null;
  addressLine?: string | null;
  customFields?: Record<string, string>;
  photoDocumentId?: string | null;
  admissionNumber?: string | null;
  /** Defaults to the academic year starts_on when omitted. */
  enrolmentStartedOn?: string | null;
  guardian: {
    givenName: string;
    familyName: string;
    relationship: string;
    email?: string | null;
    phone?: string | null;
  };
};

/**
 * Insert student + enrolment + guardian link inside an existing transaction.
 * Used by IMP-01 atomic commit. Does not BEGIN/COMMIT.
 */
export async function createStudentDirectInTransaction(
  client: PoolClient,
  accountId: string,
  input: StudentDirectCreateInput,
): Promise<{ studentId: string; enrolmentId: string; admissionNumber: string }> {
  const givenName = requireName(input.givenName, 'givenName');
  const familyName = requireName(input.familyName, 'familyName');
  const dateOfBirth = requireDob(input.dateOfBirth);
  const klass = await client.query(`SELECT id, academic_year_id, name FROM class_groups WHERE id = $1`, [
    input.classGroupId,
  ]);
  if (!klass.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found');
  if (klass.rows[0].academic_year_id !== input.academicYearId) {
    throw new TenantAccessError('ENROLMENT_INVALID', 'class does not belong to the academic year');
  }
  await assertArmBelongsToClass(client, input.classGroupId, input.classArmId);
  const yk = await yearKeyFor(client, input.academicYearId);
  const classCode = String(klass.rows[0].name ?? '').replace(/\s+/g, '');
  const admissionNumber = await allocateSchoolIdentifier(client, 'student', yk, {
    classCode,
    ...(input.admissionNumber ? { admissionNumber: input.admissionNumber } : {}),
  });
  const studentId = newId();
  const gender = normalizeGender(input.gender);
  const contactEmail = input.contactEmail?.trim().toLowerCase() || null;
  const addressLine = input.addressLine?.trim().slice(0, 240) || null;
  const customFields = mapCustomFields(input.customFields ?? {});
  const photoDocumentId = input.photoDocumentId?.trim() || null;
  await client.query(
    `INSERT INTO student_profiles (
       id, admission_number, given_name, family_name, preferred_name, date_of_birth,
       gender, contact_email, address_line, custom_fields, photo_document_id, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10::jsonb,$11,$12)`,
    [
      studentId,
      admissionNumber,
      givenName,
      familyName,
      input.preferredName?.trim() || null,
      dateOfBirth,
      gender,
      contactEmail,
      addressLine,
      JSON.stringify(customFields),
      photoDocumentId,
      accountId,
    ],
  );
  const enrolmentId = newId();
  const startedOn = await resolveEnrolmentStartedOn(
    client,
    input.academicYearId,
    input.enrolmentStartedOn,
  );
  await client.query(
    `INSERT INTO student_enrolments (
       id, student_id, academic_year_id, class_group_id, class_arm_id, started_on, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6::date,$7)`,
    [
      enrolmentId,
      studentId,
      input.academicYearId,
      input.classGroupId,
      input.classArmId?.trim() || null,
      startedOn,
      accountId,
    ],
  );
  await linkGuardian(client, accountId, studentId, input.guardian);
  return { studentId, enrolmentId, admissionNumber };
}

export async function createStudentDirect(
  client: PoolClient,
  accountId: string,
  input: StudentDirectCreateInput,
): Promise<{ student: StudentProfile; enrolment: StudentEnrolment }> {
  await client.query('BEGIN');
  try {
    const created = await createStudentDirectInTransaction(client, accountId, input);
    await client.query('COMMIT');
    const enrolments = await listEnrolments(client, created.studentId);
    return { student: await getStudent(client, created.studentId), enrolment: enrolments[0]! };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('STUDENT_CREATE_FAILED', 'Could not create student');
  }
}

export async function convertApplicationToEnrolment(
  client: PoolClient,
  accountId: string,
  applicationId: string,
  classGroupId: string,
  classArmId?: string | null,
): Promise<{
  student: StudentProfile;
  enrolment: StudentEnrolment;
  application: AdmissionApplication;
}> {
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT * FROM admission_applications WHERE id = $1 FOR UPDATE`,
      [applicationId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('APPLICATION_NOT_FOUND', 'Not found');
    const app = locked.rows[0];
    if (app.status === 'enrolled' && app.student_id) {
      throw new TenantAccessError('ALREADY_ENROLLED', 'Application already converted');
    }
    if (app.status !== 'accepted') {
      throw new TenantAccessError(
        'ENROLMENT_INVALID',
        'Only accepted applications can be converted to enrolment',
      );
    }
    if (!app.guardian_id) {
      throw new TenantAccessError('GUARDIAN_REQUIRED', 'Guardian is required before enrolment');
    }

    const klass = await client.query(
      `SELECT id, academic_year_id, name FROM class_groups WHERE id = $1`,
      [classGroupId],
    );
    if (!klass.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found');
    if (klass.rows[0].academic_year_id !== app.academic_year_id) {
      throw new TenantAccessError(
        'ENROLMENT_INVALID',
        'class does not belong to the application year',
      );
    }
    await assertArmBelongsToClass(client, classGroupId, classArmId);

    const yk = await yearKeyFor(client, app.academic_year_id);
    const classCode = String(klass.rows[0].name ?? '').replace(/\s+/g, '');
    const admissionNumber = await allocateSchoolIdentifier(client, 'student', yk, { classCode });
    const studentId = newId();
    await client.query(
      `INSERT INTO student_profiles (
         id, admission_number, given_name, family_name, preferred_name, date_of_birth,
         source_application_id, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8)`,
      [
        studentId,
        admissionNumber,
        app.given_name,
        app.family_name,
        app.preferred_name,
        app.date_of_birth,
        applicationId,
        accountId,
      ],
    );
    const enrolmentId = newId();
    const startedOn = await resolveEnrolmentStartedOn(client, app.academic_year_id, null);
    await client.query(
      `INSERT INTO student_enrolments (
         id, student_id, academic_year_id, class_group_id, class_arm_id, started_on, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6::date,$7)`,
      [
        enrolmentId,
        studentId,
        app.academic_year_id,
        classGroupId,
        classArmId?.trim() || null,
        startedOn,
        accountId,
      ],
    );
    await client.query(
      `INSERT INTO student_guardian_links (id, student_id, guardian_id, relationship, created_by)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (student_id, guardian_id) DO NOTHING`,
      [newId(), studentId, app.guardian_id, app.guardian_relationship ?? 'guardian', accountId],
    );
    await client.query(
      `UPDATE admission_applications
       SET status = 'enrolled', student_id = $2, updated_at = now()
       WHERE id = $1`,
      [applicationId, studentId],
    );
    await client.query('COMMIT');
    const enrolments = await listEnrolments(client, studentId);
    return {
      student: await getStudent(client, studentId),
      enrolment: enrolments[0]!,
      application: await getApplication(client, applicationId),
    };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('ENROLMENT_FAILED', 'Conversion rolled back');
  }
}
