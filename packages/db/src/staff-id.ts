import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole, getSchoolProfile } from './school-setup.js';
import { STAFF_ROLE_LABELS } from './staff.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireUuid(value: string, field: string): string {
  const v = String(value ?? '').trim();
  if (!UUID_RE.test(v)) {
    throw new TenantAccessError('VALIDATION_ERROR', `${field} must be a UUID`);
  }
  return v;
}

export type StaffIdRow = {
  staffId: string;
  staffNumber: string;
  givenName: string;
  familyName: string;
  roleLabel: string;
  jobTitle: string | null;
  employmentStatus: string;
  photoDocumentId: string | null;
  academicYearId: string;
  cardIssued: boolean;
  cardId: string | null;
  cardNumber: string | null;
  qrToken: string | null;
  issuedAt: string | null;
};

export type StaffIdScanView = {
  schoolName: string;
  schoolPhone: string | null;
  staffId: string;
  givenName: string;
  familyName: string;
  staffNumber: string;
  roleLabel: string;
  academicYearId: string;
  academicYearName: string;
  cardNumber: string;
  cardIssuedAt: string;
  photoDocumentId: string | null;
  attendance: {
    date: string;
    clockedInAt: string | null;
    clockedOutAt: string | null;
  };
  viewer: {
    authenticated: boolean;
    canClockAttendance: boolean;
    displayName: string | null;
  };
};

export type StaffIdClockResult = {
  staffId: string;
  date: string;
  action: 'in' | 'out';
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

function roleLabelOf(jobTitle: unknown, roleId: unknown): string {
  const title = jobTitle == null ? '' : String(jobTitle).trim();
  if (title) return title;
  const rid = roleId == null ? '' : String(roleId);
  if (rid && STAFF_ROLE_LABELS[rid]) return STAFF_ROLE_LABELS[rid];
  return 'Staff';
}

async function allocateCardNumber(client: PoolClient, academicYearId: string): Promise<string> {
  const yearRow = await client.query(
    `SELECT EXTRACT(YEAR FROM starts_on)::int AS y FROM academic_years WHERE id = $1`,
    [academicYearId],
  );
  if (!yearRow.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');
  const year = Number(yearRow.rows[0].y);
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`staff-id-card:${year}`]);
  const max = await client.query(
    `SELECT card_number FROM staff_id_cards
     WHERE card_number LIKE $1
     ORDER BY card_number DESC
     LIMIT 1`,
    [`SID-${year}-%`],
  );
  let next = 1;
  const current = max.rows[0]?.card_number ? String(max.rows[0].card_number) : null;
  if (current) {
    const m = current.match(/SID-\d+-(\d+)$/);
    if (m) next = Number(m[1]) + 1;
  }
  if (next > 99999) {
    throw new TenantAccessError('CARD_NUMBER_EXHAUSTED', 'card number sequence exhausted for year');
  }
  return `SID-${year}-${String(next).padStart(5, '0')}`;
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
      `UPDATE staff_id_cards
       SET card_number = COALESCE(card_number, $2),
           qr_token = COALESCE(qr_token, $3)
       WHERE id = $1`,
      [cardId, cardNumber, qrToken],
    );
  }
  return { cardNumber, qrToken };
}

function mapRosterRow(r: Record<string, unknown>): StaffIdRow {
  return {
    staffId: String(r.staff_id),
    staffNumber: String(r.staff_number),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    roleLabel: roleLabelOf(r.job_title, r.role_id),
    jobTitle: r.job_title == null ? null : String(r.job_title),
    employmentStatus: String(r.employment_status),
    photoDocumentId: r.photo_document_id == null ? null : String(r.photo_document_id),
    academicYearId: String(r.academic_year_id),
    cardIssued: Boolean(r.card_issued),
    cardId: r.card_id == null ? null : String(r.card_id),
    cardNumber: r.card_number == null ? null : String(r.card_number),
    qrToken: r.qr_token == null ? null : String(r.qr_token),
    issuedAt: isoStamp(r.issued_at as Date | string | null),
  };
}

export async function listStaffIdRoster(
  client: PoolClient,
  filter: {
    academicYearId: string;
    q?: string;
    limit?: number;
  },
): Promise<{ rows: StaffIdRow[]; total: number }> {
  const academicYearId = requireUuid(String(filter.academicYearId ?? ''), 'academicYearId');
  const year = await client.query(`SELECT id FROM academic_years WHERE id = $1`, [academicYearId]);
  if (!year.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');

  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 200);
  const clauses: string[] = [`s.employment_status = 'active'`];
  const params: unknown[] = [academicYearId];

  if (filter.q?.trim()) {
    params.push(`%${filter.q.trim().toLowerCase()}%`);
    clauses.push(
      `(lower(s.given_name) LIKE $${params.length} OR lower(s.family_name) LIKE $${params.length} OR lower(s.staff_number) LIKE $${params.length})`,
    );
  }

  const where = `WHERE ${clauses.join(' AND ')}`;
  const fromSql = `
    FROM staff_profiles s
    LEFT JOIN LATERAL (
      SELECT r.role_id
      FROM account_roles r
      WHERE r.account_id = s.account_id
      ORDER BY CASE r.role_id
        WHEN 'school_admin' THEN 0
        WHEN 'teacher' THEN 1
        WHEN 'bursar' THEN 2
        ELSE 9
      END
      LIMIT 1
    ) roles ON true
    LEFT JOIN staff_id_cards c
      ON c.staff_id = s.id AND c.academic_year_id = $1 AND c.status = 'issued'
  `;

  const count = await client.query(`SELECT count(*)::int AS c ${fromSql} ${where}`, params);
  params.push(limit);
  const result = await client.query(
    `SELECT s.id AS staff_id, s.staff_number, s.given_name, s.family_name, s.job_title,
            s.employment_status, s.photo_document_id, roles.role_id,
            $1::uuid AS academic_year_id, (c.id IS NOT NULL) AS card_issued, c.id AS card_id,
            c.card_number, c.qr_token, c.issued_at
     ${fromSql}
     ${where}
     ORDER BY s.family_name ASC, s.given_name ASC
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

export async function getStaffIdPrintContext(client: PoolClient): Promise<{
  schoolName: string;
  schoolPhone: string | null;
}> {
  const profile = await getSchoolProfile(client);
  return {
    schoolName: profile?.displayName?.trim() || 'School',
    schoolPhone: profile?.phone?.trim() || null,
  };
}

export async function issueStaffIdCards(
  client: PoolClient,
  accountId: string,
  input: { academicYearId: string; staffIds: string[] },
): Promise<{ issued: number; alreadyIssued: number; cards: StaffIdRow[] }> {
  const academicYearId = requireUuid(String(input.academicYearId ?? ''), 'academicYearId');
  const ids = [
    ...new Set(
      (input.staffIds ?? []).map((id) => {
        const trimmed = String(id).trim();
        return trimmed ? requireUuid(trimmed, 'staffId') : '';
      }).filter(Boolean),
    ),
  ];
  if (ids.length === 0) {
    throw new TenantAccessError('STAFF_REQUIRED', 'select at least one staff member');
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
    for (const staffId of ids) {
      const staff = await client.query(
        `SELECT id, employment_status FROM staff_profiles WHERE id = $1`,
        [staffId],
      );
      if (!staff.rows[0]) throw new TenantAccessError('STAFF_NOT_FOUND', 'staff not found');
      if (String(staff.rows[0].employment_status) !== 'active') {
        throw new TenantAccessError('STAFF_INACTIVE', 'staff is not active');
      }

      const existing = await client.query(
        `SELECT id, card_number, qr_token FROM staff_id_cards
         WHERE staff_id = $1 AND academic_year_id = $2 AND status = 'issued'`,
        [staffId, academicYearId],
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
        `INSERT INTO staff_id_cards (
           id, staff_id, academic_year_id, status, issued_by, card_number, qr_token
         ) VALUES ($1, $2, $3, 'issued', $4, $5, $6)`,
        [cardId, staffId, academicYearId, accountId, cardNumber, qrToken],
      );
      await client.query(
        `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
         VALUES ($1, $2, 'staff_id.issue', 'staff_id_card', $3, $4)`,
        [newId(), accountId, cardId, `Issued staff ID card ${cardNumber}`],
      );
      issued += 1;
    }
    await client.query('COMMIT');

    const roster = await listStaffIdRoster(client, { academicYearId, limit: 200 });
    const selected = new Set(ids);
    return {
      issued,
      alreadyIssued,
      cards: roster.rows.filter((r) => selected.has(r.staffId)),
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
            s.id AS staff_id, s.given_name, s.family_name, s.staff_number, s.job_title,
            s.photo_document_id, s.employment_status, s.account_id,
            y.name AS year_name, y.starts_on, y.ends_on,
            roles.role_id
     FROM staff_id_cards c
     JOIN staff_profiles s ON s.id = c.staff_id
     JOIN academic_years y ON y.id = c.academic_year_id
     LEFT JOIN LATERAL (
       SELECT r.role_id
       FROM account_roles r
       WHERE r.account_id = s.account_id
       ORDER BY CASE r.role_id
         WHEN 'school_admin' THEN 0
         WHEN 'teacher' THEN 1
         ELSE 9
       END
       LIMIT 1
     ) roles ON true
     WHERE c.qr_token = $1 AND c.status = 'issued'
     LIMIT 1`,
    [token],
  );
  if (!row.rows[0]) throw new TenantAccessError('CARD_NOT_FOUND', 'ID card not found');
  const r = row.rows[0] as Record<string, unknown>;
  if (String(r.employment_status) !== 'active') {
    throw new TenantAccessError('STAFF_INACTIVE', 'Staff is not active');
  }
  const today = todayIsoInUtc();
  const starts = isoDate(r.starts_on as Date | string);
  const ends = isoDate(r.ends_on as Date | string);
  if (today < starts || today > ends) {
    throw new TenantAccessError('CARD_EXPIRED', 'Card is not valid for the current session dates');
  }
  return r;
}

async function viewerCanClockStaff(
  client: PoolClient,
  accountId: string | null,
  staffAccountId: string | null,
): Promise<boolean> {
  if (!accountId) return false;
  if (await accountHasRole(client, accountId, 'school_admin')) return true;
  return Boolean(staffAccountId) && staffAccountId === accountId;
}

export async function resolveStaffIdScan(
  client: PoolClient,
  token: string,
  viewerAccountId: string | null,
): Promise<StaffIdScanView> {
  const r = await loadCardByToken(client, token);
  const profile = await getSchoolProfile(client);
  const date = todayIsoInUtc();
  const staffId = String(r.staff_id);
  const staffAccountId = r.account_id == null ? null : String(r.account_id);

  let clockedInAt: string | null = null;
  let clockedOutAt: string | null = null;
  const rec = await client.query(
    `SELECT clocked_in_at, clocked_out_at
     FROM staff_clock_records
     WHERE staff_id = $1 AND clock_date = $2::date`,
    [staffId, date],
  );
  if (rec.rows[0]) {
    clockedInAt = isoStamp(rec.rows[0].clocked_in_at as Date | string | null);
    clockedOutAt = isoStamp(rec.rows[0].clocked_out_at as Date | string | null);
  }

  const canClock = await viewerCanClockStaff(client, viewerAccountId, staffAccountId);
  const isAdmin = viewerAccountId
    ? await accountHasRole(client, viewerAccountId, 'school_admin')
    : false;
  let displayName: string | null = null;
  if (viewerAccountId) {
    const acc = await client.query(`SELECT display_name FROM school_accounts WHERE id = $1`, [
      viewerAccountId,
    ]);
    displayName = acc.rows[0]?.display_name ? String(acc.rows[0].display_name) : null;
  }
  const showPhoto = canClock || isAdmin;

  return {
    schoolName: profile?.displayName?.trim() || 'School',
    schoolPhone: profile?.phone?.trim() || null,
    staffId,
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    staffNumber: String(r.staff_number),
    roleLabel: roleLabelOf(r.job_title, r.role_id),
    academicYearId: String(r.academic_year_id),
    academicYearName: String(r.year_name),
    cardNumber: String(r.card_number ?? ''),
    cardIssuedAt: isoStamp(r.issued_at as Date | string) ?? '',
    photoDocumentId: showPhoto && r.photo_document_id != null ? String(r.photo_document_id) : null,
    attendance: {
      date,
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

export async function clockStaffIdAttendance(
  client: PoolClient,
  accountId: string,
  token: string,
  actionRaw: string,
): Promise<StaffIdClockResult> {
  const action = String(actionRaw ?? '').trim().toLowerCase();
  if (action !== 'in' && action !== 'out') {
    throw new TenantAccessError('CLOCK_ACTION_INVALID', 'action must be in or out');
  }
  const r = await loadCardByToken(client, token);
  const staffId = String(r.staff_id);
  const academicYearId = String(r.academic_year_id);
  const staffAccountId = r.account_id == null ? null : String(r.account_id);
  const date = todayIsoInUtc();

  const allowed = await viewerCanClockStaff(client, accountId, staffAccountId);
  if (!allowed) {
    throw new TenantAccessError('CLOCK_DENIED', 'Not allowed to clock this staff card');
  }

  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`, [staffId, date]);
    await client.query(
      `INSERT INTO staff_clock_records (id, staff_id, academic_year_id, clock_date)
       VALUES ($1,$2,$3,$4::date)
       ON CONFLICT (staff_id, clock_date) DO NOTHING`,
      [newId(), staffId, academicYearId, date],
    );
    const locked = await client.query(
      `SELECT id, clocked_in_at, clocked_out_at
       FROM staff_clock_records
       WHERE staff_id = $1 AND clock_date = $2::date
       FOR UPDATE`,
      [staffId, date],
    );
    const row = locked.rows[0];
    const recordId = String(row.id);

    if (action === 'in') {
      if (row.clocked_in_at) {
        throw new TenantAccessError('ALREADY_CLOCKED_IN', 'Staff already clocked in today');
      }
      await client.query(
        `UPDATE staff_clock_records
         SET clocked_in_at = now(), clocked_in_by = $2, updated_at = now()
         WHERE id = $1`,
        [recordId, accountId],
      );
    } else {
      if (!row.clocked_in_at) {
        throw new TenantAccessError(
          'CLOCK_IN_REQUIRED',
          'Staff must be clocked in before clocking out',
        );
      }
      if (row.clocked_out_at) {
        throw new TenantAccessError('ALREADY_CLOCKED_OUT', 'Staff already clocked out today');
      }
      await client.query(
        `UPDATE staff_clock_records
         SET clocked_out_at = now(), clocked_out_by = $2, updated_at = now()
         WHERE id = $1`,
        [recordId, accountId],
      );
    }

    const stamped = await client.query(
      `SELECT clocked_in_at, clocked_out_at FROM staff_clock_records WHERE id = $1`,
      [recordId],
    );
    const clockedInAt = isoStamp(stamped.rows[0].clocked_in_at as Date | string)!;
    const clockedOutAt = isoStamp(stamped.rows[0].clocked_out_at as Date | string | null);

    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1, $2, $3, 'staff_id_card', $4, $5)`,
      [
        newId(),
        accountId,
        action === 'in' ? 'staff_id.clock_in' : 'staff_id.clock_out',
        String(r.card_id),
        `${action === 'in' ? 'Clock in' : 'Clock out'} ${String(r.staff_number)} on ${date}`,
      ],
    );
    await client.query('COMMIT');
    return { staffId, date, action, clockedInAt, clockedOutAt };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function setStaffIdPhoto(
  client: PoolClient,
  accountId: string,
  staffIdRaw: string,
  documentIdRaw: string,
): Promise<{ staffId: string; photoDocumentId: string }> {
  const staffId = requireUuid(staffIdRaw, 'staffId');
  const documentId = requireUuid(documentIdRaw, 'documentId');
  const staff = await client.query(
    `SELECT id FROM staff_profiles WHERE id = $1 AND employment_status = 'active'`,
    [staffId],
  );
  if (!staff.rows[0]) throw new TenantAccessError('STAFF_NOT_FOUND', 'staff not found');
  const doc = await client.query(
    `SELECT id FROM school_documents
     WHERE id = $1 AND owner_type = 'staff' AND owner_id = $2`,
    [documentId, staffId],
  );
  if (!doc.rows[0]) {
    throw new TenantAccessError('DOC_OWNER_INVALID', 'document is not a staff photo for this person');
  }
  await client.query(
    `UPDATE staff_profiles SET photo_document_id = $2, updated_at = now() WHERE id = $1`,
    [staffId, documentId],
  );
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1, $2, 'staff_id.photo', 'staff_profile', $3, $4)`,
    [newId(), accountId, staffId, 'Linked staff ID photo'],
  );
  return { staffId, photoDocumentId: documentId };
}
