/**
 * RPT-01 essential operational reports (P0).
 *
 * Uses existing domain tables and fee settlement rules. Does not invent grading
 * bands, debtor-risk scores, statutory payroll figures or accounting ledgers.
 * Built-in/no-match scanners and payroll finalize remain out of scope.
 */
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { listActiveFormTeacherClassIds, listActiveTeachingOfferingIds } from './assignments.js';
import { escapeCsvCell } from './file-validation.js';
import { settlementOf, type Settlement } from './fees.js';

export const REPORT_KINDS = ['enrolment', 'attendance', 'results', 'fees', 'staff'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** Engineering defaults — OD-25 remains OPEN for production caps. */
export const REPORT_MAX_PAGE = 100;
export const REPORT_MAX_EXPORT_ROWS = 5_000;
export const REPORT_MAX_DATE_RANGE_DAYS = 366;

export type ReportCapability = {
  kind: ReportKind;
  label: string;
  description: string;
  exportFormats: ['csv'];
};

const CATALOG: ReportCapability[] = [
  {
    kind: 'enrolment',
    label: 'Enrolment register',
    description: 'Student enrolments by year/class with admission identifiers.',
    exportFormats: ['csv'],
  },
  {
    kind: 'attendance',
    label: 'Attendance summary',
    description: 'Recorded attendance marks only; dates without registers are omitted.',
    exportFormats: ['csv'],
  },
  {
    kind: 'results',
    label: 'Published results',
    description: 'Published result snapshots only. Drafts and unofficial totals are excluded.',
    exportFormats: ['csv'],
  },
  {
    kind: 'fees',
    label: 'Fee invoices and collections',
    description:
      'Issued invoices with allocated posted payments. Not bank confirmation or debtor risk.',
    exportFormats: ['csv'],
  },
  {
    kind: 'staff',
    label: 'Staff directory',
    description: 'Staff profile directory without salary or payroll amounts.',
    exportFormats: ['csv'],
  },
];

function isoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetweenInclusive(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) {
    throw new TenantAccessError('REPORT_DATE_INVALID', 'from must be on or before to');
  }
  return Math.floor((b - a) / 86_400_000) + 1;
}

function pageBounds(limit?: number, offset?: number): { limit: number; offset: number } {
  return {
    limit: Math.min(Math.max(limit ?? 25, 1), REPORT_MAX_PAGE),
    offset: Math.max(offset ?? 0, 0),
  };
}

async function isAdmin(client: PoolClient, accountId: string): Promise<boolean> {
  return accountHasRole(client, accountId, 'school_admin');
}

async function requireReportActor(
  client: PoolClient,
  accountId: string,
): Promise<{
  admin: boolean;
}> {
  const admin = await isAdmin(client, accountId);
  const teacher = await accountHasRole(client, accountId, 'teacher');
  if (!admin && !teacher) {
    throw new TenantAccessError(
      'REPORT_ROLE_REQUIRED',
      'Essential reports require school_admin or teacher',
    );
  }
  return { admin };
}

async function auditReportAccess(
  client: PoolClient,
  accountId: string,
  kind: ReportKind,
  format: 'json' | 'csv',
  summary: string,
): Promise<void> {
  // entity_id is UUID-typed; correlate via action + summary (kind included).
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      newId(),
      accountId,
      format === 'csv' ? `report.export.${kind}` : `report.view.${kind}`,
      'report',
      newId(),
      summary.slice(0, 400),
    ],
  );
}

export async function listReportCapabilities(
  client: PoolClient,
  accountId: string,
): Promise<ReportCapability[]> {
  const { admin } = await requireReportActor(client, accountId);
  if (admin) return [...CATALOG];
  return CATALOG.filter(
    (c) => c.kind === 'enrolment' || c.kind === 'attendance' || c.kind === 'results',
  );
}

export type EnrolmentReportRow = {
  enrolmentId: string;
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  studentStatus: string;
  enrolmentStatus: string;
  academicYearId: string;
  academicYearName: string;
  classGroupId: string;
  className: string;
  startedOn: string;
  endedOn: string | null;
};

export type EnrolmentReportResult = {
  kind: 'enrolment';
  summary: Array<{
    classGroupId: string;
    className: string;
    academicYearId: string;
    academicYearName: string;
    enrolled: number;
    withdrawn: number;
    transferred: number;
  }>;
  rows: EnrolmentReportRow[];
  total: number;
  limit: number;
  offset: number;
  admissionApplications: {
    received: number;
    under_review: number;
    offered: number;
    accepted: number;
    rejected: number;
    withdrawn: number;
    enrolled: number;
  } | null;
};

export async function enrolmentReport(
  client: PoolClient,
  accountId: string,
  filter: {
    academicYearId?: string | undefined;
    classGroupId?: string | undefined;
    status?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  },
  opts: { format: 'json' | 'csv' } = { format: 'json' },
): Promise<EnrolmentReportResult> {
  const { admin } = await requireReportActor(client, accountId);
  const { limit, offset } = pageBounds(filter.limit, filter.offset);
  const exportLimit = opts.format === 'csv' ? REPORT_MAX_EXPORT_ROWS : limit;

  let allowedClasses: Set<string> | null = null;
  if (!admin) {
    allowedClasses = new Set(await listActiveFormTeacherClassIds(client, accountId));
    if (filter.classGroupId && !allowedClasses.has(filter.classGroupId)) {
      throw new TenantAccessError('REPORT_SCOPE_DENIED', 'class is outside form-teacher scope');
    }
    if (allowedClasses.size === 0) {
      await auditReportAccess(
        client,
        accountId,
        'enrolment',
        opts.format,
        'empty form-teacher scope',
      );
      return {
        kind: 'enrolment',
        summary: [],
        rows: [],
        total: 0,
        limit,
        offset,
        admissionApplications: null,
      };
    }
  }

  const params: unknown[] = [];
  const where: string[] = [];
  if (filter.academicYearId) {
    params.push(filter.academicYearId);
    where.push(`e.academic_year_id = $${params.length}`);
  }
  if (filter.classGroupId) {
    params.push(filter.classGroupId);
    where.push(`e.class_group_id = $${params.length}`);
  }
  if (filter.status) {
    params.push(filter.status);
    where.push(`e.status = $${params.length}`);
  }
  if (allowedClasses) {
    params.push([...allowedClasses]);
    where.push(`e.class_group_id = ANY($${params.length}::uuid[])`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const summary = await client.query(
    `SELECT e.class_group_id, c.name AS class_name, e.academic_year_id, y.name AS year_name,
            count(*) FILTER (WHERE e.status = 'enrolled')::int AS enrolled,
            count(*) FILTER (WHERE e.status = 'withdrawn')::int AS withdrawn,
            count(*) FILTER (WHERE e.status = 'transferred')::int AS transferred
     FROM student_enrolments e
     JOIN class_groups c ON c.id = e.class_group_id
     LEFT JOIN grade_levels g ON g.id = c.grade_level_id
     JOIN academic_years y ON y.id = e.academic_year_id
     ${whereSql}
     GROUP BY e.class_group_id, c.name, e.academic_year_id, y.name, g.sequence_no
     ORDER BY y.name, COALESCE(g.sequence_no, 2147483647) ASC, c.name`,
    params,
  );

  const count = await client.query(
    `SELECT count(*)::int AS c
     FROM student_enrolments e
     ${whereSql}`,
    params,
  );
  const total = count.rows[0]?.c ?? 0;

  const rowParams = [...params, exportLimit, opts.format === 'csv' ? 0 : offset];
  const rows = await client.query(
    `SELECT e.id AS enrolment_id, e.student_id, e.status AS enrolment_status,
            e.started_on, e.ended_on, e.academic_year_id, e.class_group_id,
            s.admission_number, s.given_name, s.family_name, s.status AS student_status,
            y.name AS year_name, c.name AS class_name
     FROM student_enrolments e
     JOIN student_profiles s ON s.id = e.student_id
     JOIN academic_years y ON y.id = e.academic_year_id
     JOIN class_groups c ON c.id = e.class_group_id
     LEFT JOIN grade_levels g ON g.id = c.grade_level_id
     ${whereSql}
     ORDER BY y.name ASC, COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC, s.family_name ASC, s.given_name ASC, e.id ASC
     LIMIT $${rowParams.length - 1} OFFSET $${rowParams.length}`,
    rowParams,
  );

  let admissionApplications: EnrolmentReportResult['admissionApplications'] = null;
  if (admin) {
    const apps = await client.query(
      `SELECT status, count(*)::int AS c FROM admission_applications GROUP BY status`,
    );
    const bucket = {
      received: 0,
      under_review: 0,
      offered: 0,
      accepted: 0,
      rejected: 0,
      withdrawn: 0,
      enrolled: 0,
    };
    for (const r of apps.rows) {
      const key = String(r.status) as keyof typeof bucket;
      if (key in bucket) bucket[key] = Number(r.c);
    }
    admissionApplications = bucket;
  }

  await auditReportAccess(
    client,
    accountId,
    'enrolment',
    opts.format,
    `rows=${Math.min(total, exportLimit)} total=${total}`,
  );

  return {
    kind: 'enrolment',
    summary: summary.rows.map((r) => ({
      classGroupId: String(r.class_group_id),
      className: String(r.class_name),
      academicYearId: String(r.academic_year_id),
      academicYearName: String(r.year_name),
      enrolled: Number(r.enrolled),
      withdrawn: Number(r.withdrawn),
      transferred: Number(r.transferred),
    })),
    rows: rows.rows.map((r) => ({
      enrolmentId: String(r.enrolment_id),
      studentId: String(r.student_id),
      admissionNumber: String(r.admission_number),
      givenName: String(r.given_name),
      familyName: String(r.family_name),
      studentStatus: String(r.student_status),
      enrolmentStatus: String(r.enrolment_status),
      academicYearId: String(r.academic_year_id),
      academicYearName: String(r.year_name),
      classGroupId: String(r.class_group_id),
      className: String(r.class_name),
      startedOn: isoDate(r.started_on as Date | string),
      endedOn: r.ended_on ? isoDate(r.ended_on as Date | string) : null,
    })),
    total,
    limit: opts.format === 'csv' ? exportLimit : limit,
    offset: opts.format === 'csv' ? 0 : offset,
    admissionApplications,
  };
}

export type AttendanceReportRow = {
  sessionId: string;
  sessionDate: string;
  classGroupId: string;
  className: string;
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  status: string;
};

export type AttendanceReportResult = {
  kind: 'attendance';
  from: string;
  to: string;
  summary: Array<{
    classGroupId: string;
    className: string;
    sessionDate: string;
    present: number;
    absent: number;
    late: number;
    excused: number;
  }>;
  rows: AttendanceReportRow[];
  total: number;
  limit: number;
  offset: number;
};

export async function attendanceReport(
  client: PoolClient,
  accountId: string,
  filter: {
    classGroupId?: string | undefined;
    from: string;
    to: string;
    limit?: number | undefined;
    offset?: number | undefined;
  },
  opts: { format: 'json' | 'csv' } = { format: 'json' },
): Promise<AttendanceReportResult> {
  const { admin } = await requireReportActor(client, accountId);
  const span = daysBetweenInclusive(filter.from, filter.to);
  if (span > REPORT_MAX_DATE_RANGE_DAYS) {
    throw new TenantAccessError(
      'REPORT_DATE_RANGE',
      `attendance report range cannot exceed ${REPORT_MAX_DATE_RANGE_DAYS} days`,
    );
  }
  const { limit, offset } = pageBounds(filter.limit, filter.offset);
  const exportLimit = opts.format === 'csv' ? REPORT_MAX_EXPORT_ROWS : limit;

  let allowedClasses: Set<string> | null = null;
  if (!admin) {
    allowedClasses = new Set(await listActiveFormTeacherClassIds(client, accountId));
    if (filter.classGroupId && !allowedClasses.has(filter.classGroupId)) {
      throw new TenantAccessError('REPORT_SCOPE_DENIED', 'class is outside form-teacher scope');
    }
    if (allowedClasses.size === 0) {
      await auditReportAccess(client, accountId, 'attendance', opts.format, 'empty scope');
      return {
        kind: 'attendance',
        from: filter.from,
        to: filter.to,
        summary: [],
        rows: [],
        total: 0,
        limit,
        offset,
      };
    }
  }

  const params: unknown[] = [filter.from, filter.to];
  const where: string[] = [`s.session_date >= $1::date`, `s.session_date <= $2::date`];
  if (filter.classGroupId) {
    params.push(filter.classGroupId);
    where.push(`s.class_group_id = $${params.length}`);
  }
  if (allowedClasses) {
    params.push([...allowedClasses]);
    where.push(`s.class_group_id = ANY($${params.length}::uuid[])`);
  }
  const whereSql = where.join(' AND ');

  const summary = await client.query(
    `SELECT s.class_group_id, c.name AS class_name, s.session_date,
            count(*) FILTER (WHERE r.status = 'present')::int AS present,
            count(*) FILTER (WHERE r.status = 'absent')::int AS absent,
            count(*) FILTER (WHERE r.status = 'late')::int AS late,
            count(*) FILTER (WHERE r.status = 'excused')::int AS excused
     FROM attendance_sessions s
     JOIN attendance_records r ON r.session_id = s.id
     JOIN class_groups c ON c.id = s.class_group_id
     LEFT JOIN grade_levels g ON g.id = c.grade_level_id
     WHERE ${whereSql}
     GROUP BY s.class_group_id, c.name, s.session_date, g.sequence_no
     ORDER BY s.session_date ASC, COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC`,
    params,
  );

  const count = await client.query(
    `SELECT count(*)::int AS c
     FROM attendance_sessions s
     JOIN attendance_records r ON r.session_id = s.id
     WHERE ${whereSql}`,
    params,
  );
  const total = count.rows[0]?.c ?? 0;

  const rowParams = [...params, exportLimit, opts.format === 'csv' ? 0 : offset];
  const rows = await client.query(
    `SELECT s.id AS session_id, s.session_date, s.class_group_id, c.name AS class_name,
            r.student_id, r.status, sp.admission_number, sp.given_name, sp.family_name
     FROM attendance_sessions s
     JOIN attendance_records r ON r.session_id = s.id
     JOIN class_groups c ON c.id = s.class_group_id
     LEFT JOIN grade_levels g ON g.id = c.grade_level_id
     JOIN student_profiles sp ON sp.id = r.student_id
     WHERE ${whereSql}
     ORDER BY s.session_date ASC, COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC, sp.family_name ASC, sp.given_name ASC, r.student_id ASC
     LIMIT $${rowParams.length - 1} OFFSET $${rowParams.length}`,
    rowParams,
  );

  await auditReportAccess(
    client,
    accountId,
    'attendance',
    opts.format,
    `from=${filter.from} to=${filter.to} rows=${Math.min(total, exportLimit)}`,
  );

  return {
    kind: 'attendance',
    from: filter.from,
    to: filter.to,
    summary: summary.rows.map((r) => ({
      classGroupId: String(r.class_group_id),
      className: String(r.class_name),
      sessionDate: isoDate(r.session_date as Date | string),
      present: Number(r.present),
      absent: Number(r.absent),
      late: Number(r.late),
      excused: Number(r.excused),
    })),
    rows: rows.rows.map((r) => ({
      sessionId: String(r.session_id),
      sessionDate: isoDate(r.session_date as Date | string),
      classGroupId: String(r.class_group_id),
      className: String(r.class_name),
      studentId: String(r.student_id),
      admissionNumber: String(r.admission_number),
      givenName: String(r.given_name),
      familyName: String(r.family_name),
      status: String(r.status),
    })),
    total,
    limit: opts.format === 'csv' ? exportLimit : limit,
    offset: opts.format === 'csv' ? 0 : offset,
  };
}

export type ResultsReportRow = {
  snapshotId: string;
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  classSubjectOfferingId: string;
  subjectCode: string;
  subjectName: string;
  academicTermId: string;
  academicTermName: string;
  versionNo: number;
  status: 'published';
  publishedAt: string;
  enteredCount: number;
  missingCount: number;
  /** School-local weighted total when assessment weights are set; still not WAEC/ministry. */
  termTotal: number | null;
  gradeLabel: string | null;
};

export type ResultsReportResult = {
  kind: 'results';
  policyNote: string;
  rows: ResultsReportRow[];
  total: number;
  limit: number;
  offset: number;
};

export async function resultsReport(
  client: PoolClient,
  accountId: string,
  filter: {
    academicTermId?: string | undefined;
    classSubjectOfferingId?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  },
  opts: { format: 'json' | 'csv' } = { format: 'json' },
): Promise<ResultsReportResult> {
  const { admin } = await requireReportActor(client, accountId);
  const { limit, offset } = pageBounds(filter.limit, filter.offset);
  const exportLimit = opts.format === 'csv' ? REPORT_MAX_EXPORT_ROWS : limit;

  let allowedOfferings: Set<string> | null = null;
  if (!admin) {
    // Teaching assignment scope for results (not form-teacher).
    allowedOfferings = new Set(await listActiveTeachingOfferingIds(client, accountId));
    if (filter.classSubjectOfferingId && !allowedOfferings.has(filter.classSubjectOfferingId)) {
      throw new TenantAccessError(
        'REPORT_SCOPE_DENIED',
        'offering is outside teaching-assignment scope',
      );
    }
    if (allowedOfferings.size === 0) {
      await auditReportAccess(client, accountId, 'results', opts.format, 'empty teaching scope');
      return {
        kind: 'results',
        policyNote:
          'Published snapshots only. termTotal/gradeLabel are school-local when assessment weights are set; not WAEC/ministry.',
        rows: [],
        total: 0,
        limit,
        offset,
      };
    }
  }

  const params: unknown[] = [];
  const where: string[] = [`r.status = 'published'`];
  if (filter.academicTermId) {
    params.push(filter.academicTermId);
    where.push(`r.academic_term_id = $${params.length}`);
  }
  if (filter.classSubjectOfferingId) {
    params.push(filter.classSubjectOfferingId);
    where.push(`r.class_subject_offering_id = $${params.length}`);
  }
  if (allowedOfferings) {
    params.push([...allowedOfferings]);
    where.push(`r.class_subject_offering_id = ANY($${params.length}::uuid[])`);
  }
  const whereSql = where.join(' AND ');

  const count = await client.query(
    `SELECT count(*)::int AS c FROM result_snapshots r WHERE ${whereSql}`,
    params,
  );
  const total = count.rows[0]?.c ?? 0;

  const rowParams = [...params, exportLimit, opts.format === 'csv' ? 0 : offset];
  const rows = await client.query(
    `SELECT r.id, r.student_id, r.class_subject_offering_id, r.academic_term_id,
            r.version_no, r.status, r.published_at, r.entered_count, r.missing_count,
            r.term_total, r.grade_label,
            sp.admission_number, sp.given_name, sp.family_name,
            sub.code AS subject_code, sub.name AS subject_name,
            t.name AS term_name
     FROM result_snapshots r
     JOIN student_profiles sp ON sp.id = r.student_id
     JOIN class_subject_offerings o ON o.id = r.class_subject_offering_id
     JOIN subjects sub ON sub.id = o.subject_id
     JOIN academic_terms t ON t.id = r.academic_term_id
     WHERE ${whereSql}
     ORDER BY t.name ASC, sub.code ASC, sp.family_name ASC, sp.given_name ASC, r.version_no DESC
     LIMIT $${rowParams.length - 1} OFFSET $${rowParams.length}`,
    rowParams,
  );

  await auditReportAccess(
    client,
    accountId,
    'results',
    opts.format,
    `published_only rows=${Math.min(total, exportLimit)}`,
  );

  return {
    kind: 'results',
    policyNote:
      'Published snapshots only. termTotal/gradeLabel are school-local when assessment weights are set (myskolos.snapshot.v1, not WAEC).',
    rows: rows.rows.map((r) => ({
      snapshotId: String(r.id),
      studentId: String(r.student_id),
      admissionNumber: String(r.admission_number),
      givenName: String(r.given_name),
      familyName: String(r.family_name),
      classSubjectOfferingId: String(r.class_subject_offering_id),
      subjectCode: String(r.subject_code),
      subjectName: String(r.subject_name),
      academicTermId: String(r.academic_term_id),
      academicTermName: String(r.term_name),
      versionNo: Number(r.version_no),
      status: 'published',
      publishedAt: new Date(r.published_at as string).toISOString(),
      enteredCount: Number(r.entered_count),
      missingCount: Number(r.missing_count),
      termTotal: r.term_total == null ? null : Number(r.term_total),
      gradeLabel: r.grade_label == null ? null : String(r.grade_label),
    })),
    total,
    limit: opts.format === 'csv' ? exportLimit : limit,
    offset: opts.format === 'csv' ? 0 : offset,
  };
}

export type FeesReportRow = {
  invoiceId: string;
  invoiceNumber: string;
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  academicYearId: string;
  academicTermId: string;
  currency: string;
  status: string;
  grossKobo: number;
  discountKobo: number;
  totalKobo: number;
  /** Net of posted allocations minus recorded refunds on posted payments. */
  allocatedKobo: number;
  refundedKobo: number;
  outstandingKobo: number;
  settlement: Settlement;
  dueOn: string;
  issuedAt: string;
};

export type FeesReportResult = {
  kind: 'fees';
  currency: string;
  totals: {
    issuedInvoiceCount: number;
    totalGrossInvoicedKobo: number;
    totalDiscountKobo: number;
    totalInvoicedKobo: number;
    totalGrossAllocatedKobo: number;
    totalRefundedKobo: number;
    totalAllocatedKobo: number;
    totalOutstandingKobo: number;
    unpaidCount: number;
    partialCount: number;
    paidCount: number;
  };
  rows: FeesReportRow[];
  total: number;
  limit: number;
  offset: number;
  disclaimer: string;
};

export async function feesReport(
  client: PoolClient,
  accountId: string,
  filter: {
    academicYearId?: string | undefined;
    academicTermId?: string | undefined;
    settlement?: Settlement | undefined;
    includeVoided?: boolean | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  },
  opts: { format: 'json' | 'csv' } = { format: 'json' },
): Promise<FeesReportResult> {
  if (!(await isAdmin(client, accountId))) {
    throw new TenantAccessError(
      'REPORT_ADMIN_REQUIRED',
      'Fee collection reports require school_admin (bursar role not implemented; OD-40 OPEN)',
    );
  }
  const { limit, offset } = pageBounds(filter.limit, filter.offset);
  const exportLimit = opts.format === 'csv' ? REPORT_MAX_EXPORT_ROWS : limit;

  const params: unknown[] = [];
  const where: string[] = [];
  if (!filter.includeVoided) {
    where.push(`i.status = 'issued'`);
  }
  if (filter.academicYearId) {
    params.push(filter.academicYearId);
    where.push(`i.academic_year_id = $${params.length}`);
  }
  if (filter.academicTermId) {
    params.push(filter.academicTermId);
    where.push(`i.academic_term_id = $${params.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const base = await client.query(
    `SELECT i.id, i.invoice_number, i.student_id, i.academic_year_id, i.academic_term_id,
            i.currency, i.status,
            COALESCE(i.gross_kobo, i.total_kobo) AS gross_kobo,
            COALESCE(i.discount_kobo, 0) AS discount_kobo,
            i.total_kobo, i.due_on, i.issued_at,
            sp.admission_number, sp.given_name, sp.family_name,
            COALESCE((
              SELECT SUM(a.amount_kobo)::bigint
              FROM payment_allocations a
              JOIN fee_payments p ON p.id = a.payment_id
              WHERE a.invoice_id = i.id AND p.status = 'posted'
            ), 0) AS gross_allocated_kobo,
            COALESCE((
              SELECT SUM(r.amount_kobo)::bigint
              FROM payment_refunds r
              JOIN fee_payments p ON p.id = r.payment_id
              WHERE r.invoice_id = i.id AND r.status = 'recorded' AND p.status = 'posted'
            ), 0) AS refunded_kobo
     FROM student_invoices i
     JOIN student_profiles sp ON sp.id = i.student_id
     ${whereSql}
     ORDER BY i.issued_at DESC, i.invoice_number ASC`,
    params,
  );

  const mapped: FeesReportRow[] = base.rows.map((r) => {
    const gross = Number(r.gross_kobo);
    const discount = Number(r.discount_kobo);
    const total = Number(r.total_kobo);
    const grossAllocated = Number(r.gross_allocated_kobo);
    const refunded = Number(r.refunded_kobo);
    const allocated = Math.max(0, grossAllocated - refunded);
    const status = String(r.status);
    const outstanding = status === 'voided' ? 0 : Math.max(0, total - allocated);
    const settlement: Settlement = status === 'voided' ? 'unpaid' : settlementOf(total, allocated);
    return {
      invoiceId: String(r.id),
      invoiceNumber: String(r.invoice_number),
      studentId: String(r.student_id),
      admissionNumber: String(r.admission_number),
      givenName: String(r.given_name),
      familyName: String(r.family_name),
      academicYearId: String(r.academic_year_id),
      academicTermId: String(r.academic_term_id),
      currency: String(r.currency),
      status,
      grossKobo: gross,
      discountKobo: discount,
      totalKobo: total,
      allocatedKobo: allocated,
      refundedKobo: refunded,
      outstandingKobo: outstanding,
      settlement,
      dueOn: isoDate(r.due_on as Date | string),
      issuedAt: new Date(r.issued_at as string).toISOString(),
    };
  });

  const filtered = filter.settlement
    ? mapped.filter((r) => r.status === 'issued' && r.settlement === filter.settlement)
    : mapped;

  const totals = {
    issuedInvoiceCount: 0,
    totalGrossInvoicedKobo: 0,
    totalDiscountKobo: 0,
    totalInvoicedKobo: 0,
    totalGrossAllocatedKobo: 0,
    totalRefundedKobo: 0,
    totalAllocatedKobo: 0,
    totalOutstandingKobo: 0,
    unpaidCount: 0,
    partialCount: 0,
    paidCount: 0,
  };
  for (const row of filtered) {
    if (row.status !== 'issued') continue;
    totals.issuedInvoiceCount += 1;
    totals.totalGrossInvoicedKobo += row.grossKobo;
    totals.totalDiscountKobo += row.discountKobo;
    totals.totalInvoicedKobo += row.totalKobo;
    totals.totalGrossAllocatedKobo += row.allocatedKobo + row.refundedKobo;
    totals.totalRefundedKobo += row.refundedKobo;
    totals.totalAllocatedKobo += row.allocatedKobo;
    totals.totalOutstandingKobo += row.outstandingKobo;
    if (row.settlement === 'unpaid') totals.unpaidCount += 1;
    else if (row.settlement === 'partial') totals.partialCount += 1;
    else totals.paidCount += 1;
  }

  const total = filtered.length;
  const sliceStart = opts.format === 'csv' ? 0 : offset;
  const sliceEnd = sliceStart + exportLimit;
  const rows = filtered.slice(sliceStart, sliceEnd);

  await auditReportAccess(
    client,
    accountId,
    'fees',
    opts.format,
    `issued=${totals.issuedInvoiceCount} rows=${rows.length}`,
  );

  return {
    kind: 'fees',
    currency: 'NGN',
    totals,
    rows,
    total,
    limit: opts.format === 'csv' ? exportLimit : limit,
    offset: opts.format === 'csv' ? 0 : offset,
    disclaimer:
      'Net allocated = staff-recorded posted payments minus staff-recorded refunds. Discounts reduce invoice totals and are not cash collected. Not bank or gateway confirmation. Debtor-risk scoring is not included (P1).',
  };
}

export type StaffReportRow = {
  staffId: string;
  staffNumber: string;
  givenName: string;
  familyName: string;
  jobTitle: string | null;
  department: string | null;
  status: string;
  email: string | null;
};

export type StaffReportResult = {
  kind: 'staff';
  rows: StaffReportRow[];
  total: number;
  limit: number;
  offset: number;
  disclaimer: string;
};

export async function staffReport(
  client: PoolClient,
  accountId: string,
  filter: {
    status?: string | undefined;
    q?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  },
  opts: { format: 'json' | 'csv' } = { format: 'json' },
): Promise<StaffReportResult> {
  if (!(await isAdmin(client, accountId))) {
    throw new TenantAccessError(
      'REPORT_ADMIN_REQUIRED',
      'Staff directory reports require school_admin',
    );
  }
  const { limit, offset } = pageBounds(filter.limit, filter.offset);
  const exportLimit = opts.format === 'csv' ? REPORT_MAX_EXPORT_ROWS : limit;

  const params: unknown[] = [];
  const where: string[] = [];
  if (filter.status) {
    params.push(filter.status);
    where.push(`s.employment_status = $${params.length}`);
  }
  if (filter.q?.trim()) {
    params.push(`%${filter.q.trim().replace(/[%_]/g, '')}%`);
    where.push(
      `(s.staff_number ILIKE $${params.length} OR s.given_name ILIKE $${params.length} OR s.family_name ILIKE $${params.length} OR COALESCE(s.job_title,'') ILIKE $${params.length} OR COALESCE(s.department,'') ILIKE $${params.length})`,
    );
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const count = await client.query(
    `SELECT count(*)::int AS c FROM staff_profiles s ${whereSql}`,
    params,
  );
  const total = count.rows[0]?.c ?? 0;

  const rowParams = [...params, exportLimit, opts.format === 'csv' ? 0 : offset];
  const rows = await client.query(
    `SELECT s.id, s.staff_number, s.given_name, s.family_name, s.job_title, s.department,
            s.employment_status, a.email_normalized
     FROM staff_profiles s
     LEFT JOIN school_accounts a ON a.id = s.account_id
     ${whereSql}
     ORDER BY s.family_name ASC, s.given_name ASC, s.staff_number ASC
     LIMIT $${rowParams.length - 1} OFFSET $${rowParams.length}`,
    rowParams,
  );

  await auditReportAccess(
    client,
    accountId,
    'staff',
    opts.format,
    `rows=${Math.min(total, exportLimit)}`,
  );

  return {
    kind: 'staff',
    rows: rows.rows.map((r) => ({
      staffId: String(r.id),
      staffNumber: String(r.staff_number),
      givenName: String(r.given_name),
      familyName: String(r.family_name),
      jobTitle: r.job_title ? String(r.job_title) : null,
      department: r.department ? String(r.department) : null,
      status: String(r.employment_status),
      email: r.email_normalized ? String(r.email_normalized) : null,
    })),
    total,
    limit: opts.format === 'csv' ? exportLimit : limit,
    offset: opts.format === 'csv' ? 0 : offset,
    disclaimer: 'Salary and payroll amounts are never included in this report (OD-40).',
  };
}

function csvLines(headers: string[], rows: string[][]): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map((c) => escapeCsvCell(c)).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export function buildEnrolmentCsv(report: EnrolmentReportResult): string {
  return csvLines(
    [
      'admission_number',
      'given_name',
      'family_name',
      'student_status',
      'enrolment_status',
      'academic_year',
      'class_name',
      'started_on',
      'ended_on',
    ],
    report.rows.map((r) => [
      r.admissionNumber,
      r.givenName,
      r.familyName,
      r.studentStatus,
      r.enrolmentStatus,
      r.academicYearName,
      r.className,
      r.startedOn,
      r.endedOn ?? '',
    ]),
  );
}

export function buildAttendanceCsv(report: AttendanceReportResult): string {
  return csvLines(
    ['session_date', 'class_name', 'admission_number', 'given_name', 'family_name', 'status'],
    report.rows.map((r) => [
      r.sessionDate,
      r.className,
      r.admissionNumber,
      r.givenName,
      r.familyName,
      r.status,
    ]),
  );
}

export function buildResultsCsv(report: ResultsReportResult): string {
  return csvLines(
    [
      'admission_number',
      'given_name',
      'family_name',
      'subject_code',
      'subject_name',
      'term',
      'version',
      'status',
      'published_at',
      'entered_count',
      'missing_count',
      'term_total',
      'grade_label',
    ],
    report.rows.map((r) => [
      r.admissionNumber,
      r.givenName,
      r.familyName,
      r.subjectCode,
      r.subjectName,
      r.academicTermName,
      String(r.versionNo),
      r.status,
      r.publishedAt,
      String(r.enteredCount),
      String(r.missingCount),
      '',
      '',
    ]),
  );
}

export function buildFeesCsv(report: FeesReportResult): string {
  return csvLines(
    [
      'invoice_number',
      'admission_number',
      'given_name',
      'family_name',
      'currency',
      'status',
      'settlement',
      'gross_kobo',
      'discount_kobo',
      'total_kobo',
      'allocated_kobo',
      'refunded_kobo',
      'outstanding_kobo',
      'due_on',
      'issued_at',
    ],
    report.rows.map((r) => [
      r.invoiceNumber,
      r.admissionNumber,
      r.givenName,
      r.familyName,
      r.currency,
      r.status,
      r.settlement,
      String(r.grossKobo),
      String(r.discountKobo),
      String(r.totalKobo),
      String(r.allocatedKobo),
      String(r.refundedKobo),
      String(r.outstandingKobo),
      r.dueOn,
      r.issuedAt,
    ]),
  );
}

export function buildStaffCsv(report: StaffReportResult): string {
  return csvLines(
    ['staff_number', 'given_name', 'family_name', 'job_title', 'department', 'status', 'email'],
    report.rows.map((r) => [
      r.staffNumber,
      r.givenName,
      r.familyName,
      r.jobTitle ?? '',
      r.department ?? '',
      r.status,
      r.email ?? '',
    ]),
  );
}

export function reportExportFilename(kind: ReportKind, when = new Date()): string {
  const stamp = when.toISOString().slice(0, 10);
  return `myskolos-${kind}-report-${stamp}.csv`;
}
