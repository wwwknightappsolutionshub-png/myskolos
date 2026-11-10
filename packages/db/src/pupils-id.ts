import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole, getSchoolProfile } from './school-setup.js';
import { assertCanManageClassRegister } from './assignments.js';

export type PupilsIdRow = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  dateOfBirth: string;
  classGroupId: string;
  className: string;
  academicYearId: string;
  photoDocumentId: string | null;
  cardIssued: boolean;
  cardId: string | null;
  cardNumber: string | null;
  qrToken: string | null;
  issuedAt: string | null;
};

export type PupilsIdScanView = {
  schoolName: string;
  schoolPhone: string | null;
  studentId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  admissionNumber: string;
  dateOfBirth: string;
  classGroupId: string;
  className: string;
  academicYearId: string;
  academicYearName: string;
  cardNumber: string;
  cardIssuedAt: string;
  photoDocumentId: string | null;
  attendance: {
    date: string;
    status: string | null;
    clockedInAt: string | null;
    clockedOutAt: string | null;
  };
  viewer: {
    authenticated: boolean;
    canClockAttendance: boolean;
    displayName: string | null;
  };
};

export type PupilsIdClockResult = {
  studentId: string;
  classGroupId: string;
  date: string;
  action: 'in' | 'out';
  status: 'present';
  clockedInAt: string;
  clockedOutAt: string | null;
};

function isoDate(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function isoStamp(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  return value.toISOString();
}

function todayIsoInUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function newQrToken(): string {
  return randomBytes(24).toString('base64url');
}

async function allocateCardNumber(client: PoolClient, academicYearId: string): Promise<string> {
  const yearRow = await client.query(
    `SELECT EXTRACT(YEAR FROM starts_on)::int AS y FROM academic_years WHERE id = $1`,
    [academicYearId],
  );
  if (!yearRow.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');
  const year = Number(yearRow.rows[0].y);
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`pupils-id-card:${year}`]);
  const max = await client.query(
    `SELECT card_number FROM student_id_cards
     WHERE card_number LIKE $1
     ORDER BY card_number DESC
     LIMIT 1`,
    [`ID-${year}-%`],
  );
  let next = 1;
  const current = max.rows[0]?.card_number ? String(max.rows[0].card_number) : null;
  if (current) {
    const m = current.match(/ID-\d+-(\d+)$/);
    if (m) next = Number(m[1]) + 1;
  }
  if (next > 99999) {
    throw new TenantAccessError('CARD_NUMBER_EXHAUSTED', 'card number sequence exhausted for year');
  }
  return `ID-${year}-${String(next).padStart(5, '0')}`;
}

async function ensureCardCredentials(
  client: PoolClient,
  cardId: string,
  academicYearId: string,
  existingNumber: string | null,
  existingToken: string | null,
): Promise<{ cardNumber: string; qrToken: string }> {
  let cardNumber = existingNumber;
  let qrToken = existingToken;
  if (!cardNumber || !qrToken) {
    if (!cardNumber) cardNumber = await allocateCardNumber(client, academicYearId);
    if (!qrToken) qrToken = newQrToken();
    await client.query(
      `UPDATE student_id_cards
       SET card_number = COALESCE(card_number, $2),
           qr_token = COALESCE(qr_token, $3)
       WHERE id = $1`,
      [cardId, cardNumber, qrToken],
    );
  }
  return { cardNumber, qrToken };
}

function mapRosterRow(r: Record<string, unknown>): PupilsIdRow {
  return {
    studentId: String(r.student_id),
    admissionNumber: String(r.admission_number),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    preferredName: r.preferred_name == null ? null : String(r.preferred_name),
    dateOfBirth: isoDate(r.date_of_birth as Date | string),
    classGroupId: String(r.class_group_id),
    className: String(r.class_name),
    academicYearId: String(r.academic_year_id),
    photoDocumentId: r.photo_document_id == null ? null : String(r.photo_document_id),
    cardIssued: Boolean(r.card_issued),
    cardId: r.card_id == null ? null : String(r.card_id),
    cardNumber: r.card_number == null ? null : String(r.card_number),
    qrToken: r.qr_token == null ? null : String(r.qr_token),
    issuedAt: isoStamp(r.issued_at as Date | string | null),
  };
}

export async function listPupilsIdRoster(
  client: PoolClient,
  filter: {
    academicYearId: string;
    classGroupId?: string;
    q?: string;
    limit?: number;
  },
): Promise<{ rows: PupilsIdRow[]; total: number }> {
  const academicYearId = String(filter.academicYearId ?? '').trim();
  if (!academicYearId) {
    throw new TenantAccessError('YEAR_REQUIRED', 'academic year (session) is required');
  }
  const year = await client.query(`SELECT id FROM academic_years WHERE id = $1`, [academicYearId]);
  if (!year.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');

  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 200);
  const clauses: string[] = [
    `e.academic_year_id = $1`,
    `e.status = 'enrolled'`,
    `s.status = 'active'`,
  ];
  const params: unknown[] = [academicYearId];

  if (filter.classGroupId?.trim()) {
    params.push(filter.classGroupId.trim());
    clauses.push(`e.class_group_id = $${params.length}`);
  }
  if (filter.q?.trim()) {
    params.push(`%${filter.q.trim().toLowerCase()}%`);
    clauses.push(
      `(lower(s.given_name) LIKE $${params.length} OR lower(s.family_name) LIKE $${params.length} OR lower(s.admission_number) LIKE $${params.length})`,
    );
  }

  const where = `WHERE ${clauses.join(' AND ')}`;
  const fromSql = `
    FROM student_enrolments e
    INNER JOIN student_profiles s ON s.id = e.student_id
    INNER JOIN class_groups cg ON cg.id = e.class_group_id
    LEFT JOIN grade_levels gl ON gl.id = cg.grade_level_id
    LEFT JOIN student_id_cards c
      ON c.student_id = s.id AND c.academic_year_id = e.academic_year_id AND c.status = 'issued'
  `;

  const count = await client.query(`SELECT count(*)::int AS c ${fromSql} ${where}`, params);
  params.push(limit);
  const result = await client.query(
    `SELECT s.id AS student_id, s.admission_number, s.given_name, s.family_name, s.preferred_name,
            s.date_of_birth, s.photo_document_id, e.class_group_id, cg.name AS class_name,
            e.academic_year_id, (c.id IS NOT NULL) AS card_issued, c.id AS card_id,
            c.card_number, c.qr_token, c.issued_at
     ${fromSql}
     ${where}
     ORDER BY COALESCE(gl.sequence_no, 2147483647) ASC, cg.name ASC, s.family_name ASC, s.given_name ASC
     LIMIT $${params.length}`,
    params,
  );

  const mapped = result.rows.map((raw) => mapRosterRow(raw as Record<string, unknown>));
  const needsEnsure = mapped.some((row) => row.cardId && (!row.cardNumber || !row.qrToken));
  if (needsEnsure) {
    await client.query('BEGIN');
    try {
      for (const row of mapped) {
        if (row.cardId && (!row.cardNumber || !row.qrToken)) {
          const ensured = await ensureCardCredentials(
            client,
            row.cardId,
            row.academicYearId,
            row.cardNumber,
            row.qrToken,
          );
          row.cardNumber = ensured.cardNumber;
          row.qrToken = ensured.qrToken;
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
  }

  return {
    total: Number(count.rows[0]?.c ?? 0),
    rows: mapped,
  };
}

export async function getPupilsIdPrintContext(client: PoolClient): Promise<{
  schoolName: string;
  schoolPhone: string | null;
}> {
  const profile = await getSchoolProfile(client);
  return {
    schoolName: profile?.displayName?.trim() || 'School',
    schoolPhone: profile?.phone?.trim() || null,
  };
}

export async function issuePupilsIdCards(
  client: PoolClient,
  accountId: string,
  input: { academicYearId: string; studentIds: string[] },
): Promise<{ issued: number; alreadyIssued: number; cards: PupilsIdRow[] }> {
  const academicYearId = String(input.academicYearId ?? '').trim();
  if (!academicYearId) {
    throw new TenantAccessError('YEAR_REQUIRED', 'academic year (session) is required');
  }
  const ids = [...new Set((input.studentIds ?? []).map((id) => String(id).trim()).filter(Boolean))];
  if (ids.length === 0) {
    throw new TenantAccessError('STUDENTS_REQUIRED', 'select at least one student');
  }
  if (ids.length > 100) {
    throw new TenantAccessError('BATCH_TOO_LARGE', 'issue at most 100 cards per request');
  }

  const year = await client.query(`SELECT id FROM academic_years WHERE id = $1`, [academicYearId]);
  if (!year.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');

  await client.query('BEGIN');
  try {
    let issued = 0;
    let alreadyIssued = 0;
    for (const studentId of ids) {
      const enrolled = await client.query(
        `SELECT 1 FROM student_enrolments
         WHERE student_id = $1 AND academic_year_id = $2 AND status = 'enrolled'
         LIMIT 1`,
        [studentId, academicYearId],
      );
      if (!enrolled.rows[0]) {
        throw new TenantAccessError(
          'NOT_ENROLLED',
          `student ${studentId} is not enrolled in the selected session`,
        );
      }

      const existing = await client.query(
        `SELECT id, card_number, qr_token FROM student_id_cards
         WHERE student_id = $1 AND academic_year_id = $2 AND status = 'issued'`,
        [studentId, academicYearId],
      );
      if (existing.rows[0]) {
        await ensureCardCredentials(
          client,
          String(existing.rows[0].id),
          academicYearId,
          existing.rows[0].card_number == null ? null : String(existing.rows[0].card_number),
          existing.rows[0].qr_token == null ? null : String(existing.rows[0].qr_token),
        );
        alreadyIssued += 1;
        continue;
      }

      const cardId = newId();
      const cardNumber = await allocateCardNumber(client, academicYearId);
      const qrToken = newQrToken();
      await client.query(
        `INSERT INTO student_id_cards (
           id, student_id, academic_year_id, status, issued_by, card_number, qr_token
         ) VALUES ($1, $2, $3, 'issued', $4, $5, $6)`,
        [cardId, studentId, academicYearId, accountId, cardNumber, qrToken],
      );
      await client.query(
        `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
         VALUES ($1, $2, 'pupils_id.issue', 'student_id_card', $3, $4)`,
        [newId(), accountId, cardId, `Issued pupil ID card ${cardNumber}`],
      );
      issued += 1;
    }
    await client.query('COMMIT');

    const roster = await listPupilsIdRoster(client, {
      academicYearId,
      limit: 200,
    });
    const selected = new Set(ids);
    return {
      issued,
      alreadyIssued,
      cards: roster.rows.filter((r) => selected.has(r.studentId)),
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

async function loadCardByToken(client: PoolClient, rawToken: string) {
  const token = String(rawToken ?? '').trim();
  if (!token || token.length < 16 || token.length > 128) {
    throw new TenantAccessError('CARD_TOKEN_INVALID', 'Invalid card token');
  }
  const row = await client.query(
    `SELECT c.id AS card_id, c.card_number, c.qr_token, c.issued_at, c.academic_year_id,
            s.id AS student_id, s.given_name, s.family_name, s.preferred_name,
            s.admission_number, s.date_of_birth, s.photo_document_id, s.status AS student_status,
            e.id AS enrolment_id, e.class_group_id, cg.name AS class_name,
            y.name AS year_name
     FROM student_id_cards c
     JOIN student_profiles s ON s.id = c.student_id
     JOIN academic_years y ON y.id = c.academic_year_id
     LEFT JOIN student_enrolments e
       ON e.student_id = s.id
      AND e.academic_year_id = c.academic_year_id
      AND e.status = 'enrolled'
     LEFT JOIN class_groups cg ON cg.id = e.class_group_id
     WHERE c.qr_token = $1 AND c.status = 'issued'
     LIMIT 1`,
    [token],
  );
  if (!row.rows[0]) throw new TenantAccessError('CARD_NOT_FOUND', 'ID card not found');
  const r = row.rows[0] as Record<string, unknown>;
  if (String(r.student_status) !== 'active') {
    throw new TenantAccessError('STUDENT_INACTIVE', 'Student is not active');
  }
  if (!r.class_group_id || !r.enrolment_id) {
    throw new TenantAccessError('NOT_ENROLLED', 'Student is not enrolled for this card session');
  }
  return r;
}

async function viewerCanClock(
  client: PoolClient,
  accountId: string | null,
  classGroupId: string,
  date: string,
): Promise<boolean> {
  if (!accountId) return false;
  try {
    await assertCanManageClassRegister(client, accountId, classGroupId, date);
    return true;
  } catch {
    return false;
  }
}

export async function resolvePupilsIdScan(
  client: PoolClient,
  token: string,
  viewerAccountId: string | null,
): Promise<PupilsIdScanView> {
  const r = await loadCardByToken(client, token);
  const profile = await getSchoolProfile(client);
  const date = todayIsoInUtc();
  const classGroupId = String(r.class_group_id);
  const studentId = String(r.student_id);

  let status: string | null = null;
  let clockedInAt: string | null = null;
  let clockedOutAt: string | null = null;
  const session = await client.query(
    `SELECT id FROM attendance_sessions
     WHERE class_group_id = $1 AND session_date = $2::date`,
    [classGroupId, date],
  );
  if (session.rows[0]) {
    const rec = await client.query(
      `SELECT status, clocked_in_at, clocked_out_at
       FROM attendance_records
       WHERE session_id = $1 AND student_id = $2`,
      [String(session.rows[0].id), studentId],
    );
    if (rec.rows[0]) {
      status = String(rec.rows[0].status);
      clockedInAt = isoStamp(rec.rows[0].clocked_in_at as Date | string | null);
      clockedOutAt = isoStamp(rec.rows[0].clocked_out_at as Date | string | null);
    }
  }

  const canClock = await viewerCanClock(client, viewerAccountId, classGroupId, date);
  const isAdmin = viewerAccountId
    ? await accountHasRole(client, viewerAccountId, 'school_admin')
    : false;
  let displayName: string | null = null;
  if (viewerAccountId) {
    const acc = await client.query(
      `SELECT display_name FROM school_accounts WHERE id = $1`,
      [viewerAccountId],
    );
    displayName = acc.rows[0]?.display_name ? String(acc.rows[0].display_name) : null;
  }
  const showPhoto = canClock || isAdmin;

  return {
    schoolName: profile?.displayName?.trim() || 'School',
    schoolPhone: profile?.phone?.trim() || null,
    studentId,
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    preferredName: r.preferred_name == null ? null : String(r.preferred_name),
    admissionNumber: String(r.admission_number),
    dateOfBirth: isoDate(r.date_of_birth as Date | string),
    classGroupId,
    className: String(r.class_name),
    academicYearId: String(r.academic_year_id),
    academicYearName: String(r.year_name),
    cardNumber: String(r.card_number ?? ''),
    cardIssuedAt: isoStamp(r.issued_at as Date | string) ?? '',
    // Photo only for authenticated form teacher / admin; anonymous verification stays text-only.
    photoDocumentId:
      showPhoto && r.photo_document_id != null ? String(r.photo_document_id) : null,
    attendance: {
      date,
      status,
      clockedInAt,
      clockedOutAt,
    },
    viewer: {
      authenticated: Boolean(viewerAccountId),
      canClockAttendance: canClock,
      displayName,
    },
  };
}

export async function clockPupilsIdAttendance(
  client: PoolClient,
  accountId: string,
  token: string,
  actionRaw: string,
): Promise<PupilsIdClockResult> {
  const action = String(actionRaw ?? '').trim().toLowerCase();
  if (action !== 'in' && action !== 'out') {
    throw new TenantAccessError('CLOCK_ACTION_INVALID', 'action must be in or out');
  }
  const r = await loadCardByToken(client, token);
  const classGroupId = String(r.class_group_id);
  const studentId = String(r.student_id);
  const enrolmentId = String(r.enrolment_id);
  const academicYearId = String(r.academic_year_id);
  const date = todayIsoInUtc();

  await assertCanManageClassRegister(client, accountId, classGroupId, date);

  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`, [
      classGroupId,
      date,
    ]);
    await client.query(
      `INSERT INTO attendance_sessions (id, class_group_id, academic_year_id, session_date, created_by)
       VALUES ($1,$2,$3,$4::date,$5)
       ON CONFLICT (class_group_id, session_date) DO NOTHING`,
      [newId(), classGroupId, academicYearId, date, accountId],
    );
    const locked = await client.query(
      `SELECT id FROM attendance_sessions
       WHERE class_group_id = $1 AND session_date = $2::date
       FOR UPDATE`,
      [classGroupId, date],
    );
    const sessionId = String(locked.rows[0].id);
    const existing = await client.query(
      `SELECT id, status, clocked_in_at, clocked_out_at
       FROM attendance_records
       WHERE session_id = $1 AND student_id = $2
       FOR UPDATE`,
      [sessionId, studentId],
    );

    let recordId: string;
    if (!existing.rows[0]) {
      if (action === 'out') {
        throw new TenantAccessError(
          'CLOCK_IN_REQUIRED',
          'Student must be clocked in before clocking out',
        );
      }
      recordId = newId();
      await client.query(
        `INSERT INTO attendance_records (
           id, session_id, student_id, enrolment_id, status, recorded_by,
           clocked_in_at, clocked_in_by
         ) VALUES ($1,$2,$3,$4,'present',$5,now(),$5)`,
        [recordId, sessionId, studentId, enrolmentId, accountId],
      );
    } else {
      const row = existing.rows[0];
      recordId = String(row.id);
      if (action === 'in') {
        if (row.clocked_in_at) {
          throw new TenantAccessError('ALREADY_CLOCKED_IN', 'Student already clocked in today');
        }
        await client.query(
          `UPDATE attendance_records
           SET status = 'present',
               previous_status = CASE
                 WHEN status IS DISTINCT FROM 'present' THEN status ELSE previous_status END,
               corrected_by = CASE
                 WHEN status IS DISTINCT FROM 'present' THEN $2 ELSE corrected_by END,
               corrected_at = CASE
                 WHEN status IS DISTINCT FROM 'present' THEN now() ELSE corrected_at END,
               clocked_in_at = now(),
               clocked_in_by = $2,
               updated_at = now()
           WHERE id = $1`,
          [recordId, accountId],
        );
      } else {
        if (!row.clocked_in_at) {
          throw new TenantAccessError(
            'CLOCK_IN_REQUIRED',
            'Student must be clocked in before clocking out',
          );
        }
        if (row.clocked_out_at) {
          throw new TenantAccessError('ALREADY_CLOCKED_OUT', 'Student already clocked out today');
        }
        await client.query(
          `UPDATE attendance_records
           SET clocked_out_at = now(),
               clocked_out_by = $2,
               status = 'present',
               updated_at = now()
           WHERE id = $1`,
          [recordId, accountId],
        );
      }
    }

    const stamped = await client.query(
      `SELECT clocked_in_at, clocked_out_at FROM attendance_records WHERE id = $1`,
      [recordId],
    );
    const clockedInAt = isoStamp(stamped.rows[0].clocked_in_at as Date | string)!;
    const clockedOutAt = isoStamp(stamped.rows[0].clocked_out_at as Date | string | null);

    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1, $2, $3, 'student_id_card', $4, $5)`,
      [
        newId(),
        accountId,
        action === 'in' ? 'pupils_id.clock_in' : 'pupils_id.clock_out',
        String(r.card_id),
        `${action === 'in' ? 'Clock in' : 'Clock out'} ${String(r.admission_number)} on ${date}`,
      ],
    );
    await client.query('COMMIT');
    return {
      studentId,
      classGroupId,
      date,
      action,
      status: 'present',
      clockedInAt,
      clockedOutAt,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}
