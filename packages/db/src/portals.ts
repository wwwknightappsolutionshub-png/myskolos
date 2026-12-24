import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { createSchoolAccount } from './school-auth.js';
import {
  getStudent,
  listEnrolments,
  type StudentEnrolment,
  type StudentProfile,
} from './admissions.js';
import { getStudentAttendanceHistory } from './attendance.js';
import {
  listFormTeacherAssignmentsForStaff,
  listTeachingAssignmentsForStaff,
} from './assignments.js';
import { staffProfileForAccount, type StaffProfile } from './staff.js';
import { loadAnnouncementViewer, type AnnouncementViewer } from './announcements.js';

export interface PortalContext {
  accountId: string;
  roles: string[];
  staff: StaffProfile | null;
  guardian: { id: string; givenName: string; familyName: string } | null;
  student: StudentProfile | null;
  children: Array<StudentProfile & { relationship: string }>;
}

export interface PortalInvoice {
  id: string;
  invoiceNumber: string;
  studentId: string;
  dueOn: string;
  currency: string;
  totalKobo: number;
  allocatedKobo: number;
  outstandingKobo: number;
  status: string;
  settlement: string;
}

export interface PortalReceipt {
  receiptNumber: string;
  paymentNumber: string;
  amountKobo: number;
  paidOn: string;
  issuedAt: string;
}

export interface PortalPublishedResult {
  id: string;
  studentId: string;
  versionNo: number;
  status: 'published';
  publishedAt: string | null;
  className: string | null;
  subjectName: string | null;
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('PORTAL_ADMIN_REQUIRED', 'school_admin required');
  }
}

async function audit(
  client: PoolClient,
  accountId: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), accountId, action, entityType, entityId, summary],
  );
}

function isoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function mapStudentRow(r: Record<string, unknown>): StudentProfile {
  return {
    id: String(r.id),
    admissionNumber: String(r.admission_number),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    preferredName: r.preferred_name ? String(r.preferred_name) : null,
    dateOfBirth: isoDate(r.date_of_birth),
    status: r.status as StudentProfile['status'],
    sourceApplicationId: r.source_application_id ? String(r.source_application_id) : null,
    gender: r.gender ? (String(r.gender) as StudentProfile['gender']) : null,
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
      ? (String(r.fee_payment_risk) as NonNullable<StudentProfile['feePaymentRisk']>)
      : null,
    customFields: {},
    photoDocumentId: r.photo_document_id ? String(r.photo_document_id) : null,
    withdrawalOn: r.withdrawal_on ? isoDate(r.withdrawal_on) : null,
    withdrawalReason: r.withdrawal_reason ? String(r.withdrawal_reason) : null,
    graduatedOn: r.graduated_on ? isoDate(r.graduated_on) : null,
    graduationNotes: r.graduation_notes ? String(r.graduation_notes) : null,
    transferOn: r.transfer_on ? isoDate(r.transfer_on) : null,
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
    enrolledOn: r.enrolled_on ? isoDate(r.enrolled_on) : null,
  };
}

export async function getPortalContext(
  client: PoolClient,
  accountId: string,
): Promise<PortalContext> {
  const viewer = await loadAnnouncementViewer(client, accountId);
  const staff = await staffProfileForAccount(client, accountId);
  let guardian: PortalContext['guardian'] = null;
  const children: PortalContext['children'] = [];
  if (viewer.guardianId) {
    const g = await client.query(
      `SELECT id, given_name, family_name FROM guardians WHERE id = $1`,
      [viewer.guardianId],
    );
    if (g.rows[0]) {
      guardian = {
        id: String(g.rows[0].id),
        givenName: String(g.rows[0].given_name),
        familyName: String(g.rows[0].family_name),
      };
    }
    const kids = await client.query(
      `SELECT s.*, l.relationship
       FROM student_profiles s
       JOIN student_guardian_links l ON l.student_id = s.id
       WHERE l.guardian_id = $1
       ORDER BY s.family_name, s.given_name`,
      [viewer.guardianId],
    );
    for (const row of kids.rows) {
      children.push({
        ...mapStudentRow(row as Record<string, unknown>),
        relationship: String(row.relationship),
      });
    }
  }
  let student: StudentProfile | null = null;
  if (viewer.studentId) student = await getStudent(client, viewer.studentId);
  return {
    accountId,
    roles: viewer.roles,
    staff,
    guardian,
    student,
    children,
  };
}

export async function assertPortalStudentAccess(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<AnnouncementViewer> {
  const viewer = await loadAnnouncementViewer(client, accountId);
  if (viewer.roles.includes('school_admin')) return viewer;
  if (viewer.studentId === studentId) return viewer;
  if (viewer.guardianId) {
    const link = await client.query(
      `SELECT 1 FROM student_guardian_links
       WHERE guardian_id = $1 AND student_id = $2`,
      [viewer.guardianId, studentId],
    );
    if (link.rows[0]) return viewer;
  }
  const byAccount = await client.query(
    `SELECT 1
     FROM guardians g
     JOIN student_guardian_links l ON l.guardian_id = g.id
     WHERE g.account_id = $1 AND l.student_id = $2
     LIMIT 1`,
    [accountId, studentId],
  );
  if (byAccount.rows[0]) return viewer;
  throw new TenantAccessError('PORTAL_STUDENT_DENIED', 'student is not linked to this account');
}

export async function listPortalChildren(
  client: PoolClient,
  accountId: string,
): Promise<PortalContext['children']> {
  const ctx = await getPortalContext(client, accountId);
  if (!ctx.guardian)
    throw new TenantAccessError('PORTAL_GUARDIAN_REQUIRED', 'guardian portal link required');
  return ctx.children;
}

export async function getPortalStudent(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<{ student: StudentProfile; enrolments: StudentEnrolment[] }> {
  await assertPortalStudentAccess(client, accountId, studentId);
  return {
    student: await getStudent(client, studentId),
    enrolments: await listEnrolments(client, studentId),
  };
}

export async function getPortalAttendance(
  client: PoolClient,
  accountId: string,
  studentId: string,
) {
  await assertPortalStudentAccess(client, accountId, studentId);
  const { assertNoFinanceHold } = await import('./ledger.js');
  await assertNoFinanceHold(client, studentId, 'portal');
  return getStudentAttendanceHistory(client, studentId);
}

export async function listPortalPublishedResults(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<PortalPublishedResult[]> {
  await assertPortalStudentAccess(client, accountId, studentId);
  const { assertNoFinanceHold } = await import('./ledger.js');
  await assertNoFinanceHold(client, studentId, 'results');
  const result = await client.query(
    `SELECT r.id, r.student_id, r.version_no, r.status, r.published_at,
            r.payload
     FROM result_snapshots r
     WHERE r.student_id = $1 AND r.status = 'published'
     ORDER BY r.published_at DESC`,
    [studentId],
  );
  return result.rows.map((row) => {
    const payload = (row.payload ?? {}) as {
      enrolment?: { className?: string };
      offering?: { subjectName?: string };
    };
    return {
      id: String(row.id),
      studentId: String(row.student_id),
      versionNo: Number(row.version_no),
      status: 'published' as const,
      publishedAt: row.published_at ? new Date(row.published_at as Date).toISOString() : null,
      className: payload.enrolment?.className ?? null,
      subjectName: payload.offering?.subjectName ?? null,
    };
  });
}

export async function getPortalPublishedResult(
  client: PoolClient,
  accountId: string,
  studentId: string,
  snapshotId: string,
): Promise<PortalPublishedResult> {
  const rows = await listPortalPublishedResults(client, accountId, studentId);
  const found = rows.find((row) => row.id === snapshotId);
  if (!found) throw new TenantAccessError('RESULT_NOT_FOUND', 'published result not found');
  return found;
}

async function allocatedForInvoice(client: PoolClient, invoiceId: string): Promise<number> {
  const result = await client.query<{ n: string }>(
    `SELECT (
       COALESCE((
         SELECT SUM(a.amount_kobo)::bigint
         FROM payment_allocations a
         JOIN fee_payments p ON p.id = a.payment_id
         WHERE a.invoice_id = $1 AND p.status = 'posted'
       ), 0)
       -
       COALESCE((
         SELECT SUM(r.amount_kobo)::bigint
         FROM payment_refunds r
         JOIN fee_payments p ON p.id = r.payment_id
         WHERE r.invoice_id = $1 AND r.status = 'recorded' AND p.status = 'posted'
       ), 0)
     )::text AS n`,
    [invoiceId],
  );
  return Math.max(0, Number(result.rows[0]?.n ?? 0));
}

export async function listPortalInvoices(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<PortalInvoice[]> {
  await assertPortalStudentAccess(client, accountId, studentId);
  const rows = await client.query(
    `SELECT id, invoice_number, student_id, due_on, currency, total_kobo, status
     FROM student_invoices
     WHERE student_id = $1 AND status = 'issued'
     ORDER BY issued_at DESC`,
    [studentId],
  );
  const out: PortalInvoice[] = [];
  for (const row of rows.rows) {
    const total = Number(row.total_kobo);
    const allocated = await allocatedForInvoice(client, String(row.id));
    out.push({
      id: String(row.id),
      invoiceNumber: String(row.invoice_number),
      studentId: String(row.student_id),
      dueOn: isoDate(row.due_on),
      currency: String(row.currency),
      totalKobo: total,
      allocatedKobo: allocated,
      outstandingKobo: Math.max(0, total - allocated),
      status: String(row.status),
      settlement: allocated <= 0 ? 'unpaid' : allocated < total ? 'partial' : 'paid',
    });
  }
  return out;
}

export async function getPortalInvoice(
  client: PoolClient,
  accountId: string,
  studentId: string,
  invoiceId: string,
): Promise<{ invoice: PortalInvoice; receipts: PortalReceipt[] }> {
  const invoices = await listPortalInvoices(client, accountId, studentId);
  const invoice = invoices.find((row) => row.id === invoiceId);
  if (!invoice) throw new TenantAccessError('INVOICE_NOT_FOUND', 'invoice not found');
  const receipts = await client.query(
    `SELECT r.receipt_number, p.payment_number, p.amount_kobo, p.paid_on, r.issued_at
     FROM payment_receipts r
     JOIN fee_payments p ON p.id = r.payment_id
     JOIN payment_allocations a ON a.payment_id = p.id
     WHERE a.invoice_id = $1 AND p.status = 'posted'
     ORDER BY r.issued_at DESC`,
    [invoiceId],
  );
  return {
    invoice,
    receipts: receipts.rows.map((row) => ({
      receiptNumber: String(row.receipt_number),
      paymentNumber: String(row.payment_number),
      amountKobo: Number(row.amount_kobo),
      paidOn: isoDate(row.paid_on),
      issuedAt: new Date(row.issued_at as Date).toISOString(),
    })),
  };
}

export async function getStaffPortalHome(client: PoolClient, accountId: string) {
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff && !(await accountHasRole(client, accountId, 'teacher'))) {
    throw new TenantAccessError(
      'PORTAL_STAFF_REQUIRED',
      'Staff portal needs a linked staff directory profile. Ask a school administrator to create and link one for this account.',
    );
  }
  const formTeacherAssignments = staff
    ? await listFormTeacherAssignmentsForStaff(client, staff.id)
    : [];
  const teachingAssignments = staff ? await listTeachingAssignmentsForStaff(client, staff.id) : [];
  const photo = staff
    ? await client.query<{ photo_document_id: string | null }>(
        `SELECT photo_document_id FROM staff_profiles WHERE id = $1`,
        [staff.id],
      )
    : { rows: [] as Array<{ photo_document_id: string | null }> };
  return {
    staff: staff
      ? {
          id: staff.id,
          staffNumber: staff.staffNumber,
          givenName: staff.givenName,
          familyName: staff.familyName,
          jobTitle: staff.jobTitle,
          department: staff.department,
          employmentStatus: staff.employmentStatus,
          startedOn: staff.startedOn,
          phoneWhatsapp: staff.phoneWhatsapp,
          addressLine: staff.addressLine,
          accountEmail: staff.accountEmail,
          photoDocumentId: photo.rows[0]?.photo_document_id
            ? String(photo.rows[0].photo_document_id)
            : null,
        }
      : null,
    formTeacherAssignments,
    teachingAssignments,
  };
}

export async function provisionGuardianPortalAccess(
  client: PoolClient,
  actorId: string,
  input: { guardianId: string; email: string; password: string; displayName: string },
): Promise<{ accountId: string; guardianId: string; email: string }> {
  await requireAdmin(client, actorId);
  const guardian = await client.query(
    `SELECT id, account_id, given_name, family_name FROM guardians WHERE id = $1`,
    [input.guardianId],
  );
  if (!guardian.rows[0]) throw new TenantAccessError('GUARDIAN_NOT_FOUND', 'guardian not found');
  if (guardian.rows[0].account_id) {
    throw new TenantAccessError('PORTAL_ALREADY_LINKED', 'guardian already has a portal account');
  }
  let account;
  try {
    account = await createSchoolAccount(client, {
      email: input.email,
      password: input.password,
      displayName: input.displayName,
      roleId: 'parent',
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError('PORTAL_ACCOUNT_EXISTS', 'account already exists in this school');
    }
    throw err;
  }
  await client.query(`UPDATE guardians SET account_id = $2 WHERE id = $1`, [
    input.guardianId,
    account.id,
  ]);
  await audit(
    client,
    actorId,
    'portal.guardian.link',
    'guardian',
    input.guardianId,
    'linked a school-local parent account',
  );
  return { accountId: account.id, guardianId: input.guardianId, email: account.emailNormalized };
}

export async function provisionStudentPortalAccess(
  client: PoolClient,
  actorId: string,
  input: { studentId: string; email: string; password: string; displayName: string },
): Promise<{ accountId: string; studentId: string; email: string }> {
  await requireAdmin(client, actorId);
  const student = await client.query(`SELECT id, account_id FROM student_profiles WHERE id = $1`, [
    input.studentId,
  ]);
  if (!student.rows[0]) throw new TenantAccessError('STUDENT_NOT_FOUND', 'student not found');
  if (student.rows[0].account_id) {
    throw new TenantAccessError('PORTAL_ALREADY_LINKED', 'student already has a portal account');
  }
  let account;
  try {
    account = await createSchoolAccount(client, {
      email: input.email,
      password: input.password,
      displayName: input.displayName,
      roleId: 'student',
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError('PORTAL_ACCOUNT_EXISTS', 'account already exists in this school');
    }
    throw err;
  }
  await client.query(`UPDATE student_profiles SET account_id = $2 WHERE id = $1`, [
    input.studentId,
    account.id,
  ]);
  await audit(
    client,
    actorId,
    'portal.student.link',
    'student_profile',
    input.studentId,
    'linked a school-local student account',
  );
  return { accountId: account.id, studentId: input.studentId, email: account.emailNormalized };
}

/** Login state for each pupil. Creating a login stays on provisionStudentPortalAccess. */
export async function listStudentPortalAccounts(client: PoolClient, actorId: string) {
  await requireAdmin(client, actorId);
  const rows = await client.query(
    `SELECT s.id, s.admission_number, s.given_name, s.family_name, a.status AS account_status
     FROM student_profiles s
     LEFT JOIN school_accounts a ON a.id = s.account_id
     ORDER BY s.family_name, s.given_name
     LIMIT 500`,
  );
  return rows.rows.map((r) => ({
    studentId: String(r.id),
    admissionNumber: String(r.admission_number),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    loginState: r.account_status ? String(r.account_status) : 'none',
  }));
}
