import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole, getSchoolProfile } from './school-setup.js';
import { listAnnouncements } from './announcements.js';
import { createInAppNotification, unreadNotificationCount } from './messaging.js';
import { getStudentAttendanceHistory } from './attendance.js';
import { listPortalInvoices, getPortalInvoice, assertPortalStudentAccess } from './portals.js';
import { listPortalPublishedResults } from './portals.js';
import { getClassTimetable } from './timesheet.js';
import {
  activeSubstitutionsForClassWeek,
  substitutionCalendarToday,
  substitutionWeekDates,
} from './timetable-substitutions.js';
import { getSchoolCalendar } from './calendar.js';
import { createHostelLeaveOut, studentHostelView } from './hostels.js';
import { listStorePriceList } from './store.js';
import { redeemResultPinAndLoadCard } from './grade-logbook.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

async function publishedResultsOrEmpty(client: PoolClient, accountId: string, studentId: string) {
  try {
    return await listPortalPublishedResults(client, accountId, studentId);
  } catch (err) {
    if (err instanceof TenantAccessError && err.code === 'FEE_HOLD_RESULTS') return [];
    throw err;
  }
}

async function currentEnrolment(client: PoolClient, studentId: string) {
  const row = await client.query(
    `SELECT e.class_group_id, e.academic_year_id, cg.name AS class_name, y.name AS year_name
     FROM student_enrolments e
     JOIN class_groups cg ON cg.id = e.class_group_id
     JOIN academic_years y ON y.id = e.academic_year_id
     WHERE e.student_id = $1 AND e.status = 'enrolled' AND e.ended_on IS NULL
     ORDER BY e.started_on DESC
     LIMIT 1`,
    [studentId],
  );
  return row.rows[0]
    ? {
        classGroupId: String(row.rows[0].class_group_id),
        academicYearId: String(row.rows[0].academic_year_id),
        className: String(row.rows[0].class_name),
        yearName: String(row.rows[0].year_name),
      }
    : null;
}

async function formTeacherContact(client: PoolClient, classGroupId: string | null) {
  if (!classGroupId) return null;
  const row = await client.query(
    `SELECT a.display_name, s.job_title
     FROM form_teacher_assignments f
     JOIN staff_profiles s ON s.id = f.staff_profile_id
     JOIN school_accounts a ON a.id = s.account_id
     WHERE f.class_group_id = $1 AND f.status = 'active'
     LIMIT 1`,
    [classGroupId],
  );
  if (!row.rows[0]) return null;
  return {
    displayName: String(row.rows[0].display_name),
    jobTitle: row.rows[0].job_title ? String(row.rows[0].job_title) : 'Form teacher',
  };
}

function attendancePattern(history: Array<{ date: string; status: string }>) {
  const counts = { present: 0, absent: 0, late: 0, other: 0, total: history.length };
  for (const row of history) {
    const s = row.status.toLowerCase();
    if (s === 'present') counts.present += 1;
    else if (s === 'absent') counts.absent += 1;
    else if (s === 'late') counts.late += 1;
    else counts.other += 1;
  }
  return { ...counts, recent: history.slice(0, 31) };
}

async function publishedTimetable(
  client: PoolClient,
  enrolment: { classGroupId: string; academicYearId: string } | null,
) {
  if (!enrolment) return { published: false as const, bell: null, slots: [] as never[] };
  const currentTerm = await client.query(
    `SELECT id FROM academic_terms
     WHERE academic_year_id = $1 AND CURRENT_DATE BETWEEN starts_on AND ends_on
     ORDER BY starts_on DESC
     LIMIT 1`,
    [enrolment.academicYearId],
  );
  const termId = currentTerm.rows[0] ? String(currentTerm.rows[0].id) : null;
  let tt: Awaited<ReturnType<typeof getClassTimetable>>;
  try {
    tt = await getClassTimetable(client, {
      classGroupId: enrolment.classGroupId,
      academicYearId: enrolment.academicYearId,
      ...(termId ? { termId } : {}),
    });
  } catch {
    return { published: false as const, bell: null, slots: [] as never[] };
  }
  if (!tt.active || tt.active.status !== 'published') {
    return { published: false as const, bell: tt.bell, slots: [] as never[] };
  }
  const today = substitutionCalendarToday();
  const week = substitutionWeekDates(today);
  const covers = await activeSubstitutionsForClassWeek(
    client,
    enrolment.classGroupId,
    week.from,
    week.to,
  );
  const bySlotDate = new Map(covers.map((c) => [`${c.slotId}:${c.onDate}`, c]));
  return {
    published: true as const,
    bell: tt.bell,
    slots: tt.active.slots.map((slot) => {
      const [y, m, d] = week.from.split('-').map(Number);
      const cellDate = new Date(Date.UTC(y!, m! - 1, d! + (slot.weekday - 1)))
        .toISOString()
        .slice(0, 10);
      const cover = bySlotDate.get(`${slot.id}:${cellDate}`);
      if (!cover) {
        return {
          ...slot,
          coverDate: null as string | null,
          coverTeacherName: null as string | null,
        };
      }
      return {
        ...slot,
        teacherName: cover.coverTeacherName,
        roomName: cover.coverRoomName ?? slot.roomName,
        coverDate: cover.onDate,
        coverTeacherName: cover.coverTeacherName,
        plannedTeacherName: slot.teacherName,
      };
    }),
  };
}

async function pickupList(client: PoolClient, studentId: string) {
  const rows = await client.query(
    `SELECT id, full_name, phone, relationship, allowed
     FROM student_pickup_people WHERE student_id = $1
     ORDER BY created_at`,
    [studentId],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    fullName: String(r.full_name),
    phone: r.phone ? String(r.phone) : null,
    relationship: String(r.relationship),
    allowed: Boolean(r.allowed),
  }));
}

async function homeworkBoard(client: PoolClient, studentId: string, classGroupId: string | null) {
  if (!classGroupId) return [];
  const rows = await client.query(
    `SELECT t.id, t.title, t.body, t.due_on, t.published_at,
            s.status AS submission_status, s.submitted_at
     FROM homework_tasks t
     LEFT JOIN homework_submissions s
       ON s.task_id = t.id AND s.student_id = $2
     WHERE t.class_group_id = $1 AND t.published_at IS NOT NULL
       AND (
         NOT EXISTS (SELECT 1 FROM homework_task_students ts WHERE ts.task_id = t.id)
         OR EXISTS (SELECT 1 FROM homework_task_students ts WHERE ts.task_id = t.id AND ts.student_id = $2)
       )
     ORDER BY t.due_on DESC
     LIMIT 40`,
    [classGroupId, studentId],
  );
  const today = todayIso();
  return rows.rows.map((r) => {
    const dueOn = isoDate(r.due_on);
    const submitted = String(r.submission_status ?? '') === 'submitted';
    return {
      id: String(r.id),
      title: String(r.title),
      body: String(r.body ?? ''),
      dueOn,
      submitted,
      submittedAt: r.submitted_at ? new Date(String(r.submitted_at)).toISOString() : null,
      missing: !submitted && dueOn < today,
    };
  });
}

async function libraryLoans(client: PoolClient, studentId: string) {
  const rows = await client.query(
    `SELECT l.id, t.title, t.author, c.accession, l.borrowed_on, l.due_on, l.returned_on, l.fine_kobo
     FROM library_loans l
     JOIN library_copies c ON c.id = l.copy_id
     JOIN library_titles t ON t.id = c.title_id
     WHERE l.student_id = $1
     ORDER BY l.borrowed_on DESC
     LIMIT 40`,
    [studentId],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    author: String(r.author ?? ''),
    accession: String(r.accession),
    borrowedOn: isoDate(r.borrowed_on),
    dueOn: isoDate(r.due_on),
    returnedOn: r.returned_on ? isoDate(r.returned_on) : null,
    fineKobo: Number(r.fine_kobo),
    outstanding: r.returned_on == null,
  }));
}

async function transportForStudent(client: PoolClient, studentId: string) {
  const row = await client.query(
    `SELECT rs.id, r.name AS route_name, rs.pickup_time, rs.dropoff_time,
            COALESCE(rs.pickup_time, r.pickup_time) AS pickup,
            COALESCE(rs.dropoff_time, r.dropoff_time) AS dropoff,
            y.name AS year_name, t.name AS term_name
     FROM transport_route_students rs
     JOIN transport_routes r ON r.id = rs.route_id
     JOIN academic_years y ON y.id = rs.academic_year_id
     JOIN academic_terms t ON t.id = rs.academic_term_id
     WHERE rs.student_id = $1
     ORDER BY t.starts_on DESC
     LIMIT 1`,
    [studentId],
  );
  if (!row.rows[0]) return { assigned: false as const, route: null, todayScans: [] as never[] };
  const today = todayIso();
  const scans = await client
    .query(
      `SELECT scan_date, leg, action
     FROM transport_scans
     WHERE student_id = $1 AND scan_date = $2::date
     ORDER BY created_at`,
      [studentId, today],
    )
    .catch(() => ({ rows: [] as Array<Record<string, unknown>> }));
  return {
    assigned: true as const,
    route: {
      name: String(row.rows[0].route_name),
      pickupTime: row.rows[0].pickup ? String(row.rows[0].pickup).slice(0, 5) : null,
      dropoffTime: row.rows[0].dropoff ? String(row.rows[0].dropoff).slice(0, 5) : null,
      termName: String(row.rows[0].term_name),
    },
    todayScans: scans.rows.map((s) => ({
      leg: String(s.leg),
      action: String(s.action),
    })),
  };
}

async function learningPack(client: PoolClient, classGroupId: string | null) {
  if (!classGroupId) return [];
  const rows = await client.query(
    `SELECT ts.id, ts.title, s.name AS subject_name, ts.body_text, ts.status, ts.updated_at
     FROM teaching_schemes ts
     JOIN subjects s ON s.id = ts.subject_id
     WHERE ts.class_group_id = $1 AND ts.status = 'approved'
     ORDER BY ts.updated_at DESC
     LIMIT 12`,
    [classGroupId],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    subjectName: String(r.subject_name),
    excerpt: String(r.body_text ?? '').slice(0, 400),
  }));
}

async function homeDocuments(client: PoolClient, studentId: string) {
  const rows = await client.query(
    `SELECT id, document_number, title, original_filename, byte_size, uploaded_at
     FROM school_documents
     WHERE share_with_families = true
       AND lifecycle = 'accepted'
       AND scan_status = 'clean'
       AND (
         owner_type = 'school'
         OR (owner_type = 'student' AND owner_id = $1)
       )
     ORDER BY uploaded_at DESC
     LIMIT 30`,
    [studentId],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    documentNumber: String(r.document_number),
    title: String(r.title),
    filename: String(r.original_filename),
    byteSize: Number(r.byte_size),
    uploadedAt: new Date(String(r.uploaded_at)).toISOString(),
  }));
}

async function pricePack(client: PoolClient, accountId: string) {
  const list = await listStorePriceList(client, accountId);
  const items = (
    list.items as Array<{
      name: string;
      size: string;
      sellingPriceKobo: number;
      available: boolean;
      categoryName?: string;
    }>
  ).map((row) => ({
    ...row,
    pack: /uniform|book|text/i.test(`${row.name} ${row.categoryName ?? ''}`)
      ? /uniform/i.test(`${row.name} ${row.categoryName ?? ''}`)
        ? 'Uniforms'
        : 'Books'
      : 'Other',
  }));
  return { enabled: list.enabled, items };
}

export async function getPortalFamilyHome(client: PoolClient, accountId: string) {
  const { getPortalContext } = await import('./portals.js');
  const ctx = await getPortalContext(client, accountId);
  const notices = await listAnnouncements(client, accountId);
  const published = notices.filter((n) => n.status === 'published').slice(0, 8);
  const unread = await unreadNotificationCount(client, accountId);
  const unreadMessages = await unreadNotificationCount(client, accountId, { kind: 'chat_message' });
  const school = await getSchoolProfile(client);
  const children = ctx.guardian
    ? ctx.children
    : ctx.student
      ? [{ ...ctx.student, relationship: 'self' as const }]
      : [];
  const strips = [];
  for (const child of children) {
    const att = await getStudentAttendanceHistory(client, child.id);
    const todayMark = att.history.find((h) => h.date === todayIso()) ?? null;
    const invoices = await listPortalInvoices(client, accountId, child.id);
    const nextBill = invoices
      .filter((i) => i.outstandingKobo > 0)
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
    const results = await publishedResultsOrEmpty(client, accountId, child.id);
    strips.push({
      id: child.id,
      admissionNumber: child.admissionNumber,
      givenName: child.givenName,
      familyName: child.familyName,
      relationship: child.relationship,
      className: child.className,
      todayAttendance: todayMark?.status ?? null,
      nextBillKobo: nextBill?.outstandingKobo ?? 0,
      nextBillDueOn: nextBill?.dueOn ?? null,
      latestReport: results[0]
        ? {
            versionNo: results[0].versionNo,
            publishedAt: results[0].publishedAt,
          }
        : null,
    });
  }
  return {
    guardian: ctx.guardian,
    student: ctx.student,
    unread,
    unreadMessages,
    notices: published.map((n) => ({
      id: n.id,
      title: n.title,
      publishedAt: n.publishedAt,
    })),
    office: {
      schoolName: school?.displayName ?? 'School',
      phone: school?.phone ?? null,
      email: school?.email ?? null,
    },
    children: strips,
  };
}

export async function getPortalChildTools(
  client: PoolClient,
  accountId: string,
  studentId: string,
) {
  requireUuid(studentId, 'studentId');
  await assertPortalStudentAccess(client, accountId, studentId);
  const enrolment = await currentEnrolment(client, studentId);
  const attendance = await getStudentAttendanceHistory(client, studentId);
  const invoices = await listPortalInvoices(client, accountId, studentId);
  const invoiceDetails = [];
  for (const invoice of invoices) {
    invoiceDetails.push(await getPortalInvoice(client, accountId, studentId, invoice.id));
  }
  const results = await publishedResultsOrEmpty(client, accountId, studentId);
  const hostel = await studentHostelView(client, accountId, studentId).catch(() => ({
    boarders: [],
    leaveOuts: [],
    visitors: [],
  }));
  const calendar = await getSchoolCalendar(client, accountId).catch(() => ({
    from: todayIso(),
    to: todayIso(),
    canWrite: false,
    events: [],
    holidays: [],
    terms: [],
  }));
  const boarderRow = await client.query(
    `SELECT hostel_id FROM hostel_boarders WHERE student_id = $1 LIMIT 1`,
    [studentId],
  );
  const todayMark = attendance.history.find((h) => h.date === todayIso()) ?? null;
  const nextBill = invoiceDetails
    .filter(({ invoice }) => invoice.outstandingKobo > 0)
    .sort((a, b) => a.invoice.dueOn.localeCompare(b.invoice.dueOn))[0];
  return {
    today: {
      date: todayIso(),
      attendance: todayMark?.status ?? null,
      className: todayMark?.className ?? enrolment?.className ?? null,
      nextBillKobo: nextBill?.invoice.outstandingKobo ?? 0,
      nextBillDueOn: nextBill?.invoice.dueOn ?? null,
      latestReport: results[0]
        ? { versionNo: results[0].versionNo, publishedAt: results[0].publishedAt }
        : null,
    },
    attendancePattern: attendancePattern(attendance.history),
    timetable: await publishedTimetable(client, enrolment),
    bills: invoiceDetails,
    calendar,
    documents: await homeDocuments(client, studentId),
    contact: {
      formTeacher: await formTeacherContact(client, enrolment?.classGroupId ?? null),
      school: await getSchoolProfile(client).then((s) => ({
        name: s?.displayName ?? 'School',
        phone: s?.phone ?? null,
        email: s?.email ?? null,
      })),
    },
    pickup: await pickupList(client, studentId),
    isBoarder: Boolean(boarderRow.rows[0]),
    hostel,
    leaveRequests: await listFamilyLeaveRequests(client, studentId),
    transport: await transportForStudent(client, studentId),
    library: await libraryLoans(client, studentId),
    libraryRequests: await listLibraryLoanRequestsForStudent(client, studentId),
    homework: await homeworkBoard(client, studentId, enrolment?.classGroupId ?? null),
    learning: await learningPack(client, enrolment?.classGroupId ?? null),
    pricePack: await pricePack(client, accountId).catch(() => ({
      enabled: false,
      items: [] as never[],
    })),
    enrolment,
  };
}

export async function addPortalPickup(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { fullName: string; phone?: string | undefined; relationship: string },
) {
  requireUuid(studentId, 'studentId');
  await assertPortalStudentAccess(client, accountId, studentId);
  const fullName = input.fullName.trim();
  const relationship = input.relationship.trim();
  if (fullName.length < 2 || fullName.length > 120) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Collector name is required');
  }
  if (relationship.length < 2 || relationship.length > 40) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Relationship is required');
  }
  const id = newId();
  await client.query(
    `INSERT INTO student_pickup_people (id, student_id, full_name, phone, relationship, created_by)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, studentId, fullName, input.phone?.trim() || null, relationship, accountId],
  );
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'portal.pickup.add','student_pickup_people',$3,$4)`,
    [newId(), accountId, id, fullName.slice(0, 240)],
  );
  return { id };
}

export async function removePortalPickup(
  client: PoolClient,
  accountId: string,
  studentId: string,
  pickupId: string,
) {
  requireUuid(studentId, 'studentId');
  requireUuid(pickupId, 'pickupId');
  await assertPortalStudentAccess(client, accountId, studentId);
  const row = await client.query(
    `DELETE FROM student_pickup_people WHERE id = $1 AND student_id = $2 RETURNING id`,
    [pickupId, studentId],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Collector not found');
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'portal.pickup.remove','student_pickup_people',$3,'removed')`,
    [newId(), accountId, pickupId],
  );
}

export type FamilyNotifyTarget = {
  accountId: string;
  email: string;
  displayName: string;
  href: string;
  role: string;
};

async function studentDisplayName(client: PoolClient, studentId: string): Promise<string> {
  const row = await client.query(
    `SELECT given_name, family_name FROM student_profiles WHERE id = $1`,
    [studentId],
  );
  if (!row.rows[0]) return 'Student';
  return `${row.rows[0].given_name} ${row.rows[0].family_name}`.trim();
}

async function listFamilyNotifyTargets(
  client: PoolClient,
  classGroupId: string | null,
  roles: string[],
): Promise<FamilyNotifyTarget[]> {
  const unique = new Map<string, FamilyNotifyTarget>();
  if (classGroupId) {
    const form = await client.query(
      `SELECT a.id, a.email_normalized, a.display_name
       FROM form_teacher_assignments f
       JOIN staff_profiles s ON s.id = f.staff_profile_id
       JOIN school_accounts a ON a.id = s.account_id
       WHERE f.class_group_id = $1 AND f.status = 'active' AND a.status = 'active'`,
      [classGroupId],
    );
    for (const r of form.rows) {
      unique.set(String(r.id), {
        accountId: String(r.id),
        email: String(r.email_normalized),
        displayName: String(r.display_name),
        href: '/app/notifications',
        role: 'teacher',
      });
    }
  }
  if (roles.length > 0) {
    const staff = await client.query(
      `SELECT DISTINCT a.id, a.email_normalized, a.display_name, r.role_id
       FROM school_accounts a
       JOIN account_roles r ON r.account_id = a.id
       WHERE a.status = 'active' AND r.role_id = ANY($1::text[])`,
      [roles],
    );
    for (const r of staff.rows) {
      const role = String(r.role_id);
      unique.set(String(r.id), {
        accountId: String(r.id),
        email: String(r.email_normalized),
        displayName: String(r.display_name),
        href:
          role === 'librarian' || role === 'school_admin' ? '/app/library' : '/app/notifications',
        role,
      });
    }
  }
  return [...unique.values()];
}

async function fanoutFamilyNotice(
  client: PoolClient,
  targets: FamilyNotifyTarget[],
  input: { title: string; body: string; sourceType: string; sourceId: string },
) {
  for (const target of targets) {
    await createInAppNotification(client, {
      accountId: target.accountId,
      kind: 'system',
      title: input.title,
      body: input.body,
      href: target.href,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
    });
  }
}

function mapLeaveRequest(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    studentId: String(r.student_id),
    leaveOn: isoDate(r.leave_on),
    leaveAt: String(r.leave_at).match(/(\d{2}:\d{2})/)?.[1] ?? String(r.leave_at).slice(0, 5),
    comments: String(r.comments ?? ''),
    status: String(r.status),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapLibraryRequest(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    studentId: String(r.student_id),
    studentName: r.student_name ? String(r.student_name) : null,
    titleId: r.title_id ? String(r.title_id) : null,
    title: String(r.title),
    author: String(r.author ?? ''),
    category: String(r.category ?? ''),
    subject: String(r.subject ?? ''),
    loanOn: r.loan_on ? isoDate(r.loan_on) : null,
    returnOn: r.return_on ? isoDate(r.return_on) : null,
    comments: String(r.comments ?? ''),
    status: String(r.status),
    createdAt: new Date(String(r.created_at)).toISOString(),
    decidedAt: r.decided_at ? new Date(String(r.decided_at)).toISOString() : null,
  };
}

async function listFamilyLeaveRequests(client: PoolClient, studentId: string) {
  const rows = await client.query(
    `SELECT id, student_id, leave_on, leave_at, comments, status, created_at
     FROM family_leave_requests WHERE student_id = $1
     ORDER BY created_at DESC`,
    [studentId],
  );
  return rows.rows.map((r) => mapLeaveRequest(r as Record<string, unknown>));
}

async function listLibraryLoanRequestsForStudent(client: PoolClient, studentId: string) {
  const rows = await client.query(
    `SELECT id, student_id, title_id, title, author, category, subject, loan_on, return_on,
            comments, status, created_at, decided_at
     FROM library_loan_requests WHERE student_id = $1
     ORDER BY created_at DESC`,
    [studentId],
  );
  return rows.rows.map((r) => mapLibraryRequest(r as Record<string, unknown>));
}

export async function createFamilyLeaveRequest(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { leaveOn: string; leaveAt: string; comments?: string | undefined },
) {
  requireUuid(studentId, 'studentId');
  await assertPortalStudentAccess(client, accountId, studentId);
  if (!ISO_DATE.test(input.leaveOn) || !HHMM.test(input.leaveAt)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Leave date and time are required');
  }
  const comments = (input.comments ?? '').trim().slice(0, 500);
  const enrolment = await currentEnrolment(client, studentId);
  const id = newId();
  await client.query(
    `INSERT INTO family_leave_requests (id, student_id, requested_by, leave_on, leave_at, comments)
     VALUES ($1,$2,$3,$4::date,$5::time,$6)`,
    [id, studentId, accountId, input.leaveOn, input.leaveAt, comments],
  );
  const name = await studentDisplayName(client, studentId);
  const title = `Leave / exeat request · ${name}`;
  const body = `${name} · ${input.leaveOn} at ${input.leaveAt}${comments ? ` · ${comments}` : ''}`;
  const targets = await listFamilyNotifyTargets(client, enrolment?.classGroupId ?? null, [
    'school_admin',
  ]);
  await fanoutFamilyNotice(client, targets, {
    title,
    body,
    sourceType: 'family_leave_request',
    sourceId: id,
  });
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'portal.leave.request','family_leave_request',$3,$4)`,
    [newId(), accountId, id, body.slice(0, 240)],
  );
  return {
    request: (await listFamilyLeaveRequests(client, studentId)).find((row) => row.id === id),
    notifyTargets: targets,
    emailTargets: targets.filter((t) => t.role === 'school_admin'),
    remindBody: body,
  };
}

export async function listFamilyLibraryCatalog(
  client: PoolClient,
  accountId: string,
  studentId: string,
) {
  requireUuid(studentId, 'studentId');
  await assertPortalStudentAccess(client, accountId, studentId);
  const rows = await client.query(
    `SELECT t.id, t.title, t.author, t.category, t.subject,
            (SELECT count(*)::int FROM library_copies c WHERE c.title_id = t.id) AS copy_count,
            (SELECT count(*)::int
             FROM library_copies c
             WHERE c.title_id = t.id
               AND NOT EXISTS (
                 SELECT 1 FROM library_loans l
                 WHERE l.copy_id = c.id AND l.returned_on IS NULL
               )) AS available_count
     FROM library_titles t
     ORDER BY t.title, t.author`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    author: String(r.author ?? ''),
    category: String(r.category ?? ''),
    subject: String(r.subject ?? ''),
    copyCount: Number(r.copy_count ?? 0),
    availableCount: Number(r.available_count ?? 0),
  }));
}

export async function createLibraryLoanRequest(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: {
    title: string;
    titleId?: string | undefined;
    author?: string | undefined;
    category?: string | undefined;
    subject?: string | undefined;
    loanOn?: string | undefined;
    returnOn?: string | undefined;
    comments?: string | undefined;
  },
) {
  requireUuid(studentId, 'studentId');
  await assertPortalStudentAccess(client, accountId, studentId);
  let titleId: string | null = input.titleId ? requireUuid(input.titleId, 'titleId') : null;
  let titleText = input.title.trim();
  let author = (input.author ?? '').trim().slice(0, 160);
  let category = (input.category ?? '').trim().slice(0, 80);
  let subject = (input.subject ?? '').trim().slice(0, 80);
  if (titleId) {
    const book = await client.query(
      `SELECT id, title, author, category, subject FROM library_titles WHERE id = $1`,
      [titleId],
    );
    if (!book.rows[0]) throw new TenantAccessError('NOT_FOUND', 'That title is not in the library');
    titleText = String(book.rows[0].title);
    author = String(book.rows[0].author ?? '');
    category = String(book.rows[0].category ?? '');
    subject = String(book.rows[0].subject ?? '');
  }
  if (titleText.length < 1) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Title is required');
  }
  const loanOn = input.loanOn?.trim() || null;
  const returnOn = input.returnOn?.trim() || null;
  if (loanOn && !ISO_DATE.test(loanOn)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Loan date must be YYYY-MM-DD');
  }
  if (returnOn && !ISO_DATE.test(returnOn)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Return date must be YYYY-MM-DD');
  }
  if (loanOn && returnOn && returnOn < loanOn) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Return date cannot be before loan date');
  }
  const comments = (input.comments ?? '').trim().slice(0, 500);
  const enrolment = await currentEnrolment(client, studentId);
  const id = newId();
  await client.query(
    `INSERT INTO library_loan_requests (
       id, student_id, requested_by, title_id, title, author, category, subject, loan_on, return_on, comments
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10::date,$11)`,
    [
      id,
      studentId,
      accountId,
      titleId,
      titleText.slice(0, 200),
      author,
      category,
      subject,
      loanOn,
      returnOn,
      comments,
    ],
  );
  const name = await studentDisplayName(client, studentId);
  const title = `Library loan request · ${name}`;
  const body = `${name} requested “${titleText.slice(0, 80)}”.`;
  const targets = await listFamilyNotifyTargets(client, enrolment?.classGroupId ?? null, [
    'school_admin',
    'librarian',
  ]);
  await fanoutFamilyNotice(client, targets, {
    title,
    body,
    sourceType: 'library_loan_request',
    sourceId: id,
  });
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'portal.library.request','library_loan_request',$3,$4)`,
    [newId(), accountId, id, body.slice(0, 240)],
  );
  return {
    request: (await listLibraryLoanRequestsForStudent(client, studentId)).find(
      (row) => row.id === id,
    ),
    notifyTargets: targets,
    emailTargets: targets.filter((t) => t.role === 'school_admin'),
    remindBody: body,
  };
}

export async function listStaffLibraryLoanRequests(client: PoolClient, accountId: string) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const librarian = await accountHasRole(client, accountId, 'librarian');
  if (!admin && !librarian) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or librarian required');
  }
  const rows = await client.query(
    `SELECT r.id, r.student_id, r.title_id, r.title, r.author, r.category, r.subject,
            r.loan_on, r.return_on, r.comments, r.status, r.created_at, r.decided_at,
            trim(both from concat_ws(' ', sp.given_name, sp.family_name)) AS student_name
     FROM library_loan_requests r
     JOIN student_profiles sp ON sp.id = r.student_id
     ORDER BY r.created_at DESC
     LIMIT 200`,
  );
  return rows.rows.map((r) => mapLibraryRequest(r as Record<string, unknown>));
}

export async function decideLibraryLoanRequest(
  client: PoolClient,
  accountId: string,
  requestId: string,
  status: 'accepted' | 'declined' | 'closed',
) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const librarian = await accountHasRole(client, accountId, 'librarian');
  if (!admin && !librarian) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or librarian required');
  }
  requireUuid(requestId, 'requestId');
  const cur = await client.query(
    `SELECT id, student_id, requested_by, status, title FROM library_loan_requests WHERE id = $1`,
    [requestId],
  );
  if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Loan request not found');
  const from = String(cur.rows[0].status);
  const allowed =
    from === 'open'
      ? ['accepted', 'declined', 'closed']
      : from === 'accepted' || from === 'declined'
        ? ['closed']
        : [];
  if (!allowed.includes(status)) {
    throw new TenantAccessError('LIBRARY_REQUEST_STATUS', `Cannot change ${from} to ${status}`);
  }
  await client.query(
    `UPDATE library_loan_requests
     SET status = $2, decided_by = $3, decided_at = now()
     WHERE id = $1`,
    [requestId, status, accountId],
  );
  const guardianId = String(cur.rows[0].requested_by);
  const name = await studentDisplayName(client, String(cur.rows[0].student_id));
  await createInAppNotification(client, {
    accountId: guardianId,
    kind: 'system',
    title: `Library loan ${status}`,
    body: `${String(cur.rows[0].title)} for ${name} is now ${status}.`,
    href: '/app/family/library',
    sourceType: 'library_loan_request',
    sourceId: requestId,
  });
  return { id: requestId, status };
}

export async function requestPortalLeave(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { startsOn: string; endsOn: string; reason: string },
) {
  requireUuid(studentId, 'studentId');
  await assertPortalStudentAccess(client, accountId, studentId);
  if (!ISO_DATE.test(input.startsOn) || !ISO_DATE.test(input.endsOn)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Leave dates must be YYYY-MM-DD');
  }
  const view = await studentHostelView(client, accountId, studentId);
  const boarder = view.boarders[0];
  if (!boarder) {
    throw new TenantAccessError('NOT_A_BOARDER', 'This student has no hostel assignment');
  }
  return createHostelLeaveOut(client, accountId, {
    hostelId: boarder.hostelId,
    studentId,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    reason: input.reason,
  });
}

export async function markPortalHomework(
  client: PoolClient,
  accountId: string,
  studentId: string,
  taskId: string,
) {
  requireUuid(studentId, 'studentId');
  requireUuid(taskId, 'taskId');
  await assertPortalStudentAccess(client, accountId, studentId);
  const task = await client.query(
    `SELECT id, class_group_id FROM homework_tasks WHERE id = $1 AND published_at IS NOT NULL`,
    [taskId],
  );
  if (!task.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Homework is not published');
  const enrolment = await currentEnrolment(client, studentId);
  if (!enrolment || enrolment.classGroupId !== String(task.rows[0].class_group_id)) {
    throw new TenantAccessError('PORTAL_STUDENT_DENIED', 'Homework is not for this class');
  }
  const targeted = await client.query(
    `SELECT 1 FROM homework_task_students WHERE task_id = $1 AND student_id = $2`,
    [taskId, studentId],
  );
  const anyTarget = await client.query(`SELECT 1 FROM homework_task_students WHERE task_id = $1 LIMIT 1`, [taskId]);
  if (anyTarget.rows[0] && !targeted.rows[0]) {
    throw new TenantAccessError('PORTAL_STUDENT_DENIED', 'Homework is not assigned to this pupil');
  }
  await client.query(
    `INSERT INTO homework_submissions (id, task_id, student_id, status, submitted_at)
     VALUES ($1,$2,$3,'submitted', now())
     ON CONFLICT (task_id, student_id)
     DO UPDATE SET status = 'submitted', submitted_at = now()`,
    [newId(), taskId, studentId],
  );
}


export async function issueLibraryLoan(
  client: PoolClient,
  accountId: string,
  input: {
    title: string;
    author?: string | undefined;
    accession: string;
    studentId: string;
    dueOn: string;
  },
) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const librarian = await accountHasRole(client, accountId, 'librarian');
  if (!admin && !librarian) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or librarian required');
  }
  requireUuid(input.studentId, 'studentId');
  if (!ISO_DATE.test(input.dueOn)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'dueOn must be YYYY-MM-DD');
  }
  const titleText = input.title.trim();
  const accession = input.accession.trim();
  if (!titleText || !accession) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Title and accession are required');
  }
  let titleId: string;
  const existingTitle = await client.query(
    `SELECT id FROM library_titles WHERE title = $1 LIMIT 1`,
    [titleText],
  );
  if (existingTitle.rows[0]) titleId = String(existingTitle.rows[0].id);
  else {
    titleId = newId();
    await client.query(`INSERT INTO library_titles (id, title, author) VALUES ($1,$2,$3)`, [
      titleId,
      titleText.slice(0, 200),
      (input.author ?? '').trim().slice(0, 160),
    ]);
  }
  let copyId: string;
  const existingCopy = await client.query(`SELECT id FROM library_copies WHERE accession = $1`, [
    accession,
  ]);
  if (existingCopy.rows[0]) copyId = String(existingCopy.rows[0].id);
  else {
    copyId = newId();
    await client.query(`INSERT INTO library_copies (id, title_id, accession) VALUES ($1,$2,$3)`, [
      copyId,
      titleId,
      accession.slice(0, 40),
    ]);
  }
  const open = await client.query(
    `SELECT id FROM library_loans WHERE copy_id = $1 AND returned_on IS NULL`,
    [copyId],
  );
  if (open.rows[0]) throw new TenantAccessError('COPY_ON_LOAN', 'This copy is already on loan');
  const titleRow = await client.query(`SELECT title_id FROM library_copies WHERE id = $1`, [
    copyId,
  ]);
  const holdTitleId = String(titleRow.rows[0]?.title_id ?? titleId);
  await assertLibraryHoldAllowsIssue(client, holdTitleId, input.studentId);
  const id = newId();
  await client.query(
    `INSERT INTO library_loans (id, copy_id, student_id, borrowed_on, due_on, created_by)
     VALUES ($1,$2,$3, CURRENT_DATE, $4::date, $5)`,
    [id, copyId, input.studentId, input.dueOn, accountId],
  );
  await client.query(
    `UPDATE library_holds
        SET status = 'fulfilled', copy_id = $3, decided_at = now()
      WHERE id = (
        SELECT id FROM library_holds
         WHERE title_id = $1 AND student_id = $2 AND status IN ('queued', 'ready')
         ORDER BY created_at ASC
         LIMIT 1
      )`,
    [holdTitleId, input.studentId, copyId],
  );
  return { id };
}

export async function returnLibraryLoan(client: PoolClient, accountId: string, loanId: string) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const librarian = await accountHasRole(client, accountId, 'librarian');
  if (!admin && !librarian) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or librarian required');
  }
  requireUuid(loanId, 'loanId');
  await client.query('BEGIN');
  try {
  const row = await client.query(
    `UPDATE library_loans SET returned_on = CURRENT_DATE
     WHERE id = $1 AND returned_on IS NULL
     RETURNING id, copy_id, due_on, fine_kobo`,
    [loanId],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Open loan not found');
  const dueOn = String(row.rows[0].due_on).slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  if (dueOn < today && Number(row.rows[0].fine_kobo ?? 0) === 0) {
    const rules = await client.query(`SELECT daily_fine_kobo FROM library_rules WHERE id = 1`);
    const daily = Number(rules.rows[0]?.daily_fine_kobo ?? 0);
    if (daily > 0) {
      const days = Math.max(
        1,
        Math.ceil((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueOn}T00:00:00Z`)) / 86400000),
      );
      const amount = daily * days;
      await client.query(`UPDATE library_loans SET fine_kobo = $2 WHERE id = $1`, [loanId, amount]);
      await client.query(
        `INSERT INTO library_fines (id, loan_id, previous_kobo, amount_kobo, reason, created_by)
         VALUES ($1,$2,0,$3,$4,$5)`,
        [newId(), loanId, amount, 'Overdue daily fine on return', accountId],
      );
      const copyTitle = await client.query(
        `SELECT t.title, l.student_id
         FROM library_loans l
         JOIN library_copies c ON c.id = l.copy_id
         JOIN library_titles t ON t.id = c.title_id
         WHERE l.id = $1`,
        [loanId],
      );
      const { syncLibraryFineCharge } = await import('./ledger.js');
      await syncLibraryFineCharge(client, accountId, {
        loanId,
        studentId: String(copyTitle.rows[0]?.student_id ?? ''),
        title: String(copyTitle.rows[0]?.title ?? 'Library'),
        amountKobo: amount,
      });
    }
  }
  const copy = await client.query(`SELECT title_id FROM library_copies WHERE id = $1`, [
    String(row.rows[0].copy_id),
  ]);
  const titleId = copy.rows[0] ? String(copy.rows[0].title_id) : '';
  if (titleId) {
    await client.query(
      `UPDATE library_holds
          SET status = 'ready', copy_id = $2, decided_at = now()
        WHERE id = (
          SELECT id FROM library_holds
           WHERE title_id = $1 AND status = 'queued'
           ORDER BY created_at ASC
           LIMIT 1
        )`,
      [titleId, String(row.rows[0].copy_id)],
    );
  }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

async function requireLibrarianOrAdmin(client: PoolClient, accountId: string) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const librarian = await accountHasRole(client, accountId, 'librarian');
  if (!admin && !librarian) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or librarian required');
  }
}

export async function createStaffLibraryTitle(
  client: PoolClient,
  accountId: string,
  input: {
    title: string;
    author?: string | undefined;
    category?: string | undefined;
    subject?: string | undefined;
    copies: string[];
  },
) {
  await requireLibrarianOrAdmin(client, accountId);
  const titleText = input.title.trim();
  if (!titleText) throw new TenantAccessError('VALIDATION_ERROR', 'Title is required');
  const copies = [
    ...new Set(input.copies.map((row) => row.trim()).filter((row) => row.length > 0)),
  ];
  if (copies.length === 0) {
    throw new TenantAccessError('VALIDATION_ERROR', 'At least one accession number is required');
  }
  if (copies.some((row) => row.length > 40)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Accession must be 40 characters or fewer');
  }
  const taken = await client.query(
    `SELECT accession FROM library_copies WHERE accession = ANY($1::text[])`,
    [copies],
  );
  if (taken.rows[0]) {
    throw new TenantAccessError(
      'ACCESSION_TAKEN',
      `Accession ${String(taken.rows[0].accession)} is already on the shelf`,
    );
  }
  const titleId = newId();
  await client.query(
    `INSERT INTO library_titles (id, title, author, category, subject)
     VALUES ($1,$2,$3,$4,$5)`,
    [
      titleId,
      titleText.slice(0, 200),
      (input.author ?? '').trim().slice(0, 160),
      (input.category ?? '').trim().slice(0, 80),
      (input.subject ?? '').trim().slice(0, 80),
    ],
  );
  const copyRows: Array<{ id: string; accession: string }> = [];
  for (const accession of copies) {
    const copyId = newId();
    await client.query(`INSERT INTO library_copies (id, title_id, accession) VALUES ($1,$2,$3)`, [
      copyId,
      titleId,
      accession,
    ]);
    copyRows.push({ id: copyId, accession });
  }
  return {
    id: titleId,
    title: titleText.slice(0, 200),
    author: (input.author ?? '').trim().slice(0, 160),
    category: (input.category ?? '').trim().slice(0, 80),
    subject: (input.subject ?? '').trim().slice(0, 80),
    copyCount: copyRows.length,
    availableCount: copyRows.length,
    copies: copyRows,
  };
}

export async function listStaffLibraryCatalog(client: PoolClient, accountId: string) {
  await requireLibrarianOrAdmin(client, accountId);
  const rows = await client.query(
    `SELECT t.id, t.title, t.author, t.category, t.subject,
            (SELECT count(*)::int FROM library_copies c WHERE c.title_id = t.id) AS copy_count,
            (SELECT count(*)::int
             FROM library_copies c
             WHERE c.title_id = t.id
               AND NOT EXISTS (
                 SELECT 1 FROM library_loans l
                 WHERE l.copy_id = c.id AND l.returned_on IS NULL
               )) AS available_count
     FROM library_titles t
     ORDER BY t.title
     LIMIT 400`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    author: r.author ? String(r.author) : '',
    category: r.category ? String(r.category) : '',
    subject: r.subject ? String(r.subject) : '',
    copyCount: Number(r.copy_count),
    availableCount: Number(r.available_count),
  }));
}

export async function listStaffLibraryLoans(
  client: PoolClient,
  accountId: string,
  overdueOnly = false,
) {
  await requireLibrarianOrAdmin(client, accountId);
  const rows = await client.query(
    `SELECT l.id, l.borrowed_on, l.due_on, l.returned_on, l.fine_kobo, l.ledger_charge_id,
            ch.status AS charge_status,
            c.accession, t.title, t.author,
            trim(both from concat_ws(' ', sp.given_name, sp.family_name)) AS student_name,
            sp.id AS student_id
     FROM library_loans l
     JOIN library_copies c ON c.id = l.copy_id
     JOIN library_titles t ON t.id = c.title_id
     JOIN student_profiles sp ON sp.id = l.student_id
     LEFT JOIN student_charges ch ON ch.id = l.ledger_charge_id
     WHERE l.returned_on IS NULL
       AND ($1::boolean IS FALSE OR l.due_on < CURRENT_DATE)
     ORDER BY l.due_on ASC, t.title
     LIMIT 400`,
    [overdueOnly],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    studentId: String(r.student_id),
    studentName: String(r.student_name),
    title: String(r.title),
    author: r.author ? String(r.author) : '',
    accession: String(r.accession),
    borrowedOn: String(r.borrowed_on).slice(0, 10),
    dueOn: String(r.due_on).slice(0, 10),
    overdue: String(r.due_on).slice(0, 10) < new Date().toISOString().slice(0, 10),
    fineKobo: Number(r.fine_kobo),
    chargeId: r.ledger_charge_id ? String(r.ledger_charge_id) : null,
    chargeStatus: r.charge_status ? String(r.charge_status) : null,
  }));
}

async function assertLibraryHoldAllowsIssue(
  client: PoolClient,
  titleId: string,
  studentId: string,
): Promise<void> {
  const available = await client.query(
    `SELECT count(*)::int AS c
       FROM library_copies c
      WHERE c.title_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM library_loans l WHERE l.copy_id = c.id AND l.returned_on IS NULL
        )`,
    [titleId],
  );
  const others = await client.query(
    `SELECT count(*)::int AS c
       FROM library_holds
      WHERE title_id = $1 AND student_id <> $2 AND status IN ('queued', 'ready')`,
    [titleId, studentId],
  );
  const own = await client.query(
    `SELECT id FROM library_holds
      WHERE title_id = $1 AND student_id = $2 AND status IN ('queued', 'ready')
      LIMIT 1`,
    [titleId, studentId],
  );
  const free = Number(available.rows[0]?.c ?? 0);
  const heldForOthers = Number(others.rows[0]?.c ?? 0);
  if (free <= heldForOthers && !own.rows[0]) {
    throw new TenantAccessError('LIBRARY_HELD', 'That title is on hold for another pupil');
  }
}

export async function getLibraryRules(client: PoolClient, accountId: string) {
  await requireLibrarianOrAdmin(client, accountId);
  const row = await client.query(
    `SELECT daily_fine_kobo, max_open_loans FROM library_rules WHERE id = 1`,
  );
  return {
    dailyFineKobo: Number(row.rows[0]?.daily_fine_kobo ?? 0),
    maxOpenLoans: Number(row.rows[0]?.max_open_loans ?? 3),
  };
}

export async function putLibraryRules(
  client: PoolClient,
  accountId: string,
  input: { dailyFineKobo: number; maxOpenLoans: number },
) {
  await requireLibrarianOrAdmin(client, accountId);
  await client.query(
    `INSERT INTO library_rules (id, daily_fine_kobo, max_open_loans, updated_by)
     VALUES (1, $1, $2, $3)
     ON CONFLICT (id) DO UPDATE
       SET daily_fine_kobo = EXCLUDED.daily_fine_kobo,
           max_open_loans = EXCLUDED.max_open_loans,
           updated_at = now(),
           updated_by = EXCLUDED.updated_by`,
    [input.dailyFineKobo, input.maxOpenLoans, accountId],
  );
  return getLibraryRules(client, accountId);
}

export async function listLibraryHolds(client: PoolClient, accountId: string) {
  await requireLibrarianOrAdmin(client, accountId);
  const rows = await client.query(
    `SELECT h.id, h.status, h.created_at, t.title, t.author,
            trim(both from concat_ws(' ', sp.given_name, sp.family_name)) AS student_name,
            sp.id AS student_id, c.accession
       FROM library_holds h
       JOIN library_titles t ON t.id = h.title_id
       JOIN student_profiles sp ON sp.id = h.student_id
       LEFT JOIN library_copies c ON c.id = h.copy_id
      WHERE h.status IN ('queued', 'ready')
      ORDER BY h.created_at ASC
      LIMIT 400`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    studentId: String(r.student_id),
    studentName: String(r.student_name),
    title: String(r.title),
    author: r.author ? String(r.author) : '',
    status: String(r.status),
    accession: r.accession == null ? null : String(r.accession),
    createdAt: new Date(String(r.created_at)).toISOString(),
  }));
}

export async function placeLibraryHold(
  client: PoolClient,
  accountId: string,
  input: { titleId: string; studentId: string },
) {
  await requireLibrarianOrAdmin(client, accountId);
  const titleId = requireUuid(input.titleId, 'titleId');
  const studentId = requireUuid(input.studentId, 'studentId');
  const title = await client.query(`SELECT id FROM library_titles WHERE id = $1`, [titleId]);
  if (!title.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Title not found');
  const student = await client.query(
    `SELECT id FROM student_profiles WHERE id = $1 AND status = 'active'`,
    [studentId],
  );
  if (!student.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Student not found');
  const id = newId();
  try {
    await client.query(
      `INSERT INTO library_holds (id, title_id, student_id, status, created_by)
       VALUES ($1,$2,$3,'queued',$4)`,
      [id, titleId, studentId, accountId],
    );
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === '23505')
      throw new TenantAccessError('HOLD_EXISTS', 'This pupil already has a hold on that title');
    throw err;
  }
  return { id, status: 'queued' as const };
}

export async function cancelLibraryHold(client: PoolClient, accountId: string, holdId: string) {
  await requireLibrarianOrAdmin(client, accountId);
  requireUuid(holdId, 'holdId');
  const row = await client.query(
    `UPDATE library_holds SET status = 'cancelled', decided_at = now()
      WHERE id = $1 AND status IN ('queued', 'ready')
      RETURNING id`,
    [holdId],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Open hold not found');
}

export async function adjustLibraryFine(
  client: PoolClient,
  accountId: string,
  loanId: string,
  input: { amountKobo: number; reason: string },
) {
  await requireLibrarianOrAdmin(client, accountId);
  requireUuid(loanId, 'loanId');
  const reason = input.reason.trim();
  if (!reason) throw new TenantAccessError('VALIDATION_ERROR', 'Reason is required');
  await client.query('BEGIN');
  try {
    const loan = await client.query(
      `SELECT l.id, l.fine_kobo, l.student_id, t.title
       FROM library_loans l
       JOIN library_copies c ON c.id = l.copy_id
       JOIN library_titles t ON t.id = c.title_id
       WHERE l.id = $1
       FOR UPDATE OF l`,
      [loanId],
    );
    if (!loan.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Loan not found');
    const previous = Number(loan.rows[0].fine_kobo ?? 0);
    await client.query(`UPDATE library_loans SET fine_kobo = $2 WHERE id = $1`, [
      loanId,
      input.amountKobo,
    ]);
    await client.query(
      `INSERT INTO library_fines (id, loan_id, previous_kobo, amount_kobo, reason, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [newId(), loanId, previous, input.amountKobo, reason.slice(0, 500), accountId],
    );
    const { syncLibraryFineCharge } = await import('./ledger.js');
    const billed = await syncLibraryFineCharge(client, accountId, {
      loanId,
      studentId: String(loan.rows[0].student_id),
      title: String(loan.rows[0].title),
      amountKobo: input.amountKobo,
    });
    await client.query('COMMIT');
    return {
      loanId,
      previousKobo: previous,
      amountKobo: input.amountKobo,
      chargeId: billed.chargeId,
      chargeStatus: billed.status,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function checkPortalResultPin(
  client: PoolClient,
  accountId: string,
  studentId: string,
  pinCode: string,
) {
  requireUuid(studentId, 'studentId');
  await assertPortalStudentAccess(client, accountId, studentId);
  const student = await client.query(
    `SELECT admission_number FROM student_profiles WHERE id = $1`,
    [studentId],
  );
  if (!student.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Student not found');
  return redeemResultPinAndLoadCard(client, {
    pinCode,
    admissionNumber: String(student.rows[0].admission_number),
  });
}
