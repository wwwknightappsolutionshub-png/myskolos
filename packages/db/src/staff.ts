import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';

export const STAFF_EMPLOYMENT_STATUSES = ['active', 'inactive', 'suspended'] as const;
export type StaffEmploymentStatus = (typeof STAFF_EMPLOYMENT_STATUSES)[number];

/** Roles that belong on the school staff / members directory (not parent/student). */
export const STAFF_DIRECTORY_ROLES = [
  'school_admin',
  'teacher',
  'bursar',
  'accounts',
  'health_officer',
  'librarian',
  'house_master',
  'storekeeper',
  'driver',
  'bus_coordinator',
] as const;
export type StaffDirectoryRole = (typeof STAFF_DIRECTORY_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<string, string> = {
  school_admin: 'Admin',
  teacher: 'Teacher',
  bursar: 'Bursar',
  accounts: 'Accounts',
  health_officer: 'Health officer',
  librarian: 'Librarian',
  house_master: 'House master',
  storekeeper: 'Storekeeper',
  driver: 'Driver',
  bus_coordinator: 'Bus coordinator',
};

export type StaffMemberStatus = 'invited' | 'active' | 'inactive' | 'suspended' | 'hr_only';

export interface StaffMember {
  key: string;
  accountId: string | null;
  staffProfileId: string | null;
  staffNumber: string | null;
  name: string;
  email: string | null;
  roleId: string;
  roleLabel: string;
  status: StaffMemberStatus;
  jobTitle: string | null;
  department: string | null;
  phone: string | null;
  employmentStatus: StaffEmploymentStatus | null;
}

export interface StaffProfile {
  id: string;
  accountId: string | null;
  staffNumber: string;
  givenName: string;
  familyName: string;
  employmentStatus: StaffEmploymentStatus;
  jobTitle: string | null;
  department: string | null;
  startedOn: string | null;
  endedOn: string | null;
  phoneWhatsapp: string | null;
  addressLine: string | null;
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
  accountNumberMasked: string | null;
  accountEmail: string | null;
  accountStatus: string | null;
}

export interface TeacherAccountOption {
  id: string;
  email: string;
  displayName: string;
  status: string;
  staffProfileId: string | null;
}

export interface StaffWriteInput {
  givenName?: string | undefined;
  familyName?: string | undefined;
  accountId?: string | null | undefined;
  jobTitle?: string | null | undefined;
  department?: string | null | undefined;
  startedOn?: string | null | undefined;
  endedOn?: string | null | undefined;
  employmentStatus?: StaffEmploymentStatus | undefined;
  phoneWhatsapp?: string | null | undefined;
  addressLine?: string | null | undefined;
  bankName?: string | null | undefined;
  accountName?: string | null | undefined;
  accountNumber?: string | null | undefined;
}

const STAFF_SELECT = `SELECT s.id, s.account_id, s.staff_number, s.given_name, s.family_name, s.employment_status,
            s.job_title, s.department, s.started_on, s.ended_on,
            s.phone_whatsapp, s.address_line,
            s.bank_name, s.account_name, s.account_number,
            a.email_normalized, a.status AS account_status
     FROM staff_profiles s
     LEFT JOIN school_accounts a ON a.id = s.account_id`;

function isoDate(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  if (!text) return null;
  return text.slice(0, 10);
}

function optionalText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function assertEmploymentDates(startedOn: string | null, endedOn: string | null): void {
  if (endedOn && startedOn && endedOn < startedOn) {
    throw new TenantAccessError('STAFF_DATES_INVALID', 'endedOn cannot be before startedOn');
  }
}

function maskAccountNumber(value: string | null): string | null {
  if (!value) return null;
  if (value.length < 4) return '****';
  return `${'•'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`;
}

function mapStaff(r: Record<string, unknown>, revealAccountNumber: boolean): StaffProfile {
  const accountNumber = r.account_number ? String(r.account_number) : null;
  return {
    id: String(r.id),
    accountId: r.account_id ? String(r.account_id) : null,
    staffNumber: String(r.staff_number),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    employmentStatus: r.employment_status as StaffEmploymentStatus,
    jobTitle: r.job_title ? String(r.job_title) : null,
    department: r.department ? String(r.department) : null,
    startedOn: isoDate(r.started_on),
    endedOn: isoDate(r.ended_on),
    phoneWhatsapp: r.phone_whatsapp ? String(r.phone_whatsapp) : null,
    addressLine: r.address_line ? String(r.address_line) : null,
    bankName: r.bank_name ? String(r.bank_name) : null,
    accountName: r.account_name ? String(r.account_name) : null,
    accountNumber: revealAccountNumber ? accountNumber : null,
    accountNumberMasked: maskAccountNumber(accountNumber),
    accountEmail: r.email_normalized ? String(r.email_normalized) : null,
    accountStatus: r.account_status ? String(r.account_status) : null,
  };
}

export function normalizeStaffBankDetails(input: {
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
}): { bankName: string | null; accountName: string | null; accountNumber: string | null } {
  const bankName = optionalText(input.bankName);
  const accountName = optionalText(input.accountName);
  const digits = (input.accountNumber ?? '').replace(/\s+/g, '');
  const accountNumber = digits.length ? digits : null;
  const any = Boolean(bankName || accountName || accountNumber);
  if (!any) return { bankName: null, accountName: null, accountNumber: null };
  if (!bankName || !accountName || !accountNumber) {
    throw new TenantAccessError(
      'STAFF_BANK_INCOMPLETE',
      'Bank name, account name, and 10-digit account number are required together',
    );
  }
  if (!/^[0-9]{10}$/.test(accountNumber)) {
    throw new TenantAccessError(
      'STAFF_BANK_ACCOUNT_INVALID',
      'Staff account number must be exactly 10 digits',
    );
  }
  return { bankName, accountName, accountNumber };
}

async function allocateStaffNumber(client: PoolClient): Promise<string> {
  const yearKey = String(new Date().getUTCFullYear());
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ('staff', $1, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences
     SET next_value = next_value + 1
     WHERE kind = 'staff' AND year_key = $1
     RETURNING next_value - 1 AS n`,
    [yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate staff number');
  return `STA-${yearKey}-${String(n).padStart(4, '0')}`;
}

async function audit(
  client: PoolClient,
  accountId: string,
  action: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), accountId, action, 'staff_profile', entityId, summary],
  );
}

export async function listStaffProfiles(
  client: PoolClient,
  query?: string | undefined,
): Promise<StaffProfile[]> {
  const q = query?.trim();
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const result = await client.query(
      `${STAFF_SELECT}
       WHERE s.staff_number ILIKE $1
          OR s.given_name ILIKE $1
          OR s.family_name ILIKE $1
          OR COALESCE(s.job_title, '') ILIKE $1
          OR COALESCE(s.department, '') ILIKE $1
       ORDER BY s.family_name ASC, s.given_name ASC`,
      [like],
    );
    return result.rows.map((r) => mapStaff(r as Record<string, unknown>, false));
  }
  const result = await client.query(`${STAFF_SELECT} ORDER BY s.family_name ASC, s.given_name ASC`);
  return result.rows.map((r) => mapStaff(r as Record<string, unknown>, false));
}

export async function listStaffMembers(
  client: PoolClient,
  filters?: { query?: string; role?: string; status?: string },
): Promise<StaffMember[]> {
  const roleFilter =
    filters?.role && STAFF_DIRECTORY_ROLES.includes(filters.role as StaffDirectoryRole)
      ? filters.role
      : null;
  const statusFilter = filters?.status?.trim() || null;
  const q = filters?.query?.trim()
    ? `%${filters.query.trim().replace(/[%_]/g, '')}%`
    : null;

  const accounts = await client.query(
    `SELECT a.id AS account_id,
            a.email_normalized,
            a.display_name,
            a.status AS account_status,
            (
              SELECT r.role_id
              FROM account_roles r
              WHERE r.account_id = a.id
                AND r.role_id = ANY($1::text[])
              ORDER BY CASE r.role_id
                WHEN 'school_admin' THEN 0
                WHEN 'teacher' THEN 1
                WHEN 'bursar' THEN 2
                ELSE 9
              END
              LIMIT 1
            ) AS role_id,
            s.id AS staff_id,
            s.staff_number,
            s.given_name,
            s.family_name,
            s.employment_status,
            s.job_title,
            s.department,
            s.phone_whatsapp
     FROM school_accounts a
     LEFT JOIN staff_profiles s ON s.account_id = a.id
     WHERE EXISTS (
       SELECT 1 FROM account_roles r
       WHERE r.account_id = a.id AND r.role_id = ANY($1::text[])
     )
     ORDER BY a.display_name ASC`,
    [[...STAFF_DIRECTORY_ROLES]],
  );

  const members: StaffMember[] = accounts.rows.map((r) => {
    const given = r.given_name ? String(r.given_name) : '';
    const family = r.family_name ? String(r.family_name) : '';
    const profileName = `${given} ${family}`.trim();
    const roleId = String(r.role_id ?? 'teacher');
    const accountStatus = String(r.account_status);
    let status: StaffMemberStatus = 'active';
    if (accountStatus === 'invited') status = 'invited';
    else if (accountStatus === 'suspended') status = 'suspended';
    else if (r.employment_status && String(r.employment_status) !== 'active') status = 'inactive';
    return {
      key: `acct:${String(r.account_id)}`,
      accountId: String(r.account_id),
      staffProfileId: r.staff_id ? String(r.staff_id) : null,
      staffNumber: r.staff_number ? String(r.staff_number) : null,
      name: profileName || String(r.display_name),
      email: String(r.email_normalized),
      roleId,
      roleLabel: STAFF_ROLE_LABELS[roleId] ?? roleId,
      status,
      jobTitle: r.job_title ? String(r.job_title) : null,
      department: r.department ? String(r.department) : null,
      phone: r.phone_whatsapp ? String(r.phone_whatsapp) : null,
      employmentStatus: r.employment_status
        ? (String(r.employment_status) as StaffEmploymentStatus)
        : null,
    };
  });

  const orphans = await client.query(
    `SELECT s.id, s.staff_number, s.given_name, s.family_name, s.employment_status, s.job_title,
            s.department, s.phone_whatsapp
     FROM staff_profiles s
     WHERE s.account_id IS NULL
     ORDER BY s.family_name ASC, s.given_name ASC`,
  );
  for (const r of orphans.rows) {
    const title = r.job_title ? String(r.job_title) : 'Teacher';
    members.push({
      key: `hr:${String(r.id)}`,
      accountId: null,
      staffProfileId: String(r.id),
      staffNumber: String(r.staff_number),
      name: `${String(r.given_name)} ${String(r.family_name)}`.trim(),
      email: null,
      roleId: 'teacher',
      roleLabel: title,
      status: String(r.employment_status) === 'active' ? 'hr_only' : 'inactive',
      jobTitle: r.job_title ? String(r.job_title) : null,
      department: r.department ? String(r.department) : null,
      phone: r.phone_whatsapp ? String(r.phone_whatsapp) : null,
      employmentStatus: String(r.employment_status) as StaffEmploymentStatus,
    });
  }

  return members.filter((m) => {
    if (roleFilter && m.roleId !== roleFilter) return false;
    if (statusFilter && statusFilter !== 'all' && m.status !== statusFilter) return false;
    if (q) {
      const hay = `${m.name} ${m.email ?? ''} ${m.staffNumber ?? ''} ${m.department ?? ''} ${m.jobTitle ?? ''}`.toLowerCase();
      const needle = q.replace(/%/g, '').toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

export async function listTeacherAccounts(client: PoolClient): Promise<TeacherAccountOption[]> {
  const result = await client.query(
    `SELECT a.id, a.email_normalized, a.display_name, a.status, s.id AS staff_id
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id AND r.role_id = 'teacher'
     LEFT JOIN staff_profiles s ON s.account_id = a.id
     ORDER BY a.display_name ASC`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    email: String(r.email_normalized),
    displayName: String(r.display_name),
    status: String(r.status),
    staffProfileId: r.staff_id ? String(r.staff_id) : null,
  }));
}

export async function getStaffProfile(
  client: PoolClient,
  staffId: string,
): Promise<StaffProfile | null> {
  const result = await client.query(`${STAFF_SELECT} WHERE s.id = $1`, [staffId]);
  return result.rows[0] ? mapStaff(result.rows[0] as Record<string, unknown>, true) : null;
}

export async function requireStaffProfile(
  client: PoolClient,
  staffId: string,
): Promise<StaffProfile> {
  const staff = await getStaffProfile(client, staffId);
  if (!staff) throw new TenantAccessError('STAFF_NOT_FOUND', 'staff not found');
  return staff;
}

export async function staffProfileForAccount(
  client: PoolClient,
  accountId: string,
): Promise<StaffProfile | null> {
  const result = await client.query(`${STAFF_SELECT} WHERE s.account_id = $1`, [accountId]);
  return result.rows[0] ? mapStaff(result.rows[0] as Record<string, unknown>, false) : null;
}

export async function createStaffProfile(
  client: PoolClient,
  actorId: string,
  input: StaffWriteInput,
): Promise<StaffProfile> {
  const givenName = input.givenName?.trim() ?? '';
  const familyName = input.familyName?.trim() ?? '';
  if (!givenName || !familyName) {
    throw new TenantAccessError('STAFF_INVALID', 'given and family name are required');
  }
  const jobTitle = optionalText(input.jobTitle);
  const department = optionalText(input.department);
  const startedOn = input.startedOn ?? null;
  const endedOn = input.endedOn ?? null;
  assertEmploymentDates(startedOn, endedOn);
  const accountId: string | null = input.accountId ? String(input.accountId) : null;
  if (accountId) {
    const account = await client.query(`SELECT id, status FROM school_accounts WHERE id = $1`, [
      accountId,
    ]);
    if (!account.rows[0])
      throw new TenantAccessError('STAFF_ACCOUNT_NOT_FOUND', 'account not found');
    const accountStatus = String(account.rows[0].status);
    if (accountStatus !== 'active' && accountStatus !== 'invited') {
      throw new TenantAccessError('STAFF_ACCOUNT_INACTIVE', 'account is not active');
    }
    const capable = await client.query(
      `SELECT 1 FROM account_roles WHERE account_id = $1 AND role_id = ANY($2::text[]) LIMIT 1`,
      [accountId, [...STAFF_DIRECTORY_ROLES]],
    );
    if (!capable.rowCount) {
      throw new TenantAccessError(
        'STAFF_NOT_STAFF_ROLE',
        'account must have a school staff role',
      );
    }
    const existing = await staffProfileForAccount(client, accountId);
    if (existing) throw new TenantAccessError('STAFF_ACCOUNT_LINKED', 'account already linked');
  }
  const id = newId();
  const staffNumber = await allocateStaffNumber(client);
  try {
    await client.query(
      `INSERT INTO staff_profiles (
         id, account_id, staff_number, given_name, family_name, employment_status,
         job_title, department, started_on, ended_on, phone_whatsapp, address_line, created_by
       ) VALUES ($1,$2,$3,$4,$5,'active',$6,$7,$8,$9,$10,$11,$12)`,
      [
        id,
        accountId,
        staffNumber,
        givenName,
        familyName,
        jobTitle,
        department,
        startedOn,
        endedOn,
        optionalText(input.phoneWhatsapp ?? null),
        optionalText(input.addressLine ?? null),
        actorId,
      ],
    );
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      throw new TenantAccessError('STAFF_CONFLICT', 'staff number or account already in use');
    }
    throw err;
  }
  await audit(client, actorId, 'staff.create', id, `created ${staffNumber}`);
  const created = await getStaffProfile(client, id);
  if (!created) throw new TenantAccessError('STAFF_INVALID', 'create failed');
  return created;
}

export async function updateStaffProfile(
  client: PoolClient,
  staffId: string,
  patch: StaffWriteInput,
  actorId?: string,
): Promise<StaffProfile> {
  const existing = await requireStaffProfile(client, staffId);
  const employmentStatus = patch.employmentStatus ?? existing.employmentStatus;
  if (!STAFF_EMPLOYMENT_STATUSES.includes(employmentStatus)) {
    throw new TenantAccessError('STAFF_INVALID', 'invalid employment status');
  }
  const givenName = patch.givenName?.trim() ?? existing.givenName;
  const familyName = patch.familyName?.trim() ?? existing.familyName;
  if (!givenName || !familyName) {
    throw new TenantAccessError('STAFF_INVALID', 'given and family name are required');
  }
  const jobTitle = patch.jobTitle === undefined ? existing.jobTitle : optionalText(patch.jobTitle);
  const department =
    patch.department === undefined ? existing.department : optionalText(patch.department);
  const startedOn = patch.startedOn === undefined ? existing.startedOn : patch.startedOn;
  const endedOn = patch.endedOn === undefined ? existing.endedOn : patch.endedOn;
  assertEmploymentDates(startedOn, endedOn);
  const phoneWhatsapp =
    patch.phoneWhatsapp === undefined
      ? existing.phoneWhatsapp
      : optionalText(patch.phoneWhatsapp);
  const addressLine =
    patch.addressLine === undefined ? existing.addressLine : optionalText(patch.addressLine);
  const bankTouched =
    patch.bankName !== undefined ||
    patch.accountName !== undefined ||
    patch.accountNumber !== undefined;
  const bank = bankTouched
    ? normalizeStaffBankDetails({
        bankName: patch.bankName === undefined ? existing.bankName : patch.bankName,
        accountName: patch.accountName === undefined ? existing.accountName : patch.accountName,
        accountNumber:
          patch.accountNumber === undefined ? existing.accountNumber : patch.accountNumber,
      })
    : {
        bankName: existing.bankName,
        accountName: existing.accountName,
        accountNumber: existing.accountNumber,
      };
  await client.query(
    `UPDATE staff_profiles
     SET employment_status = $2, given_name = $3, family_name = $4,
         job_title = $5, department = $6, started_on = $7, ended_on = $8,
         phone_whatsapp = $9, address_line = $10,
         bank_name = $11, account_name = $12, account_number = $13,
         updated_at = now()
     WHERE id = $1`,
    [
      staffId,
      employmentStatus,
      givenName,
      familyName,
      jobTitle,
      department,
      startedOn,
      endedOn,
      phoneWhatsapp,
      addressLine,
      bank.bankName,
      bank.accountName,
      bank.accountNumber,
    ],
  );
  if (actorId) {
    await audit(
      client,
      actorId,
      'staff.update',
      staffId,
      `updated ${existing.staffNumber} status=${employmentStatus}`,
    );
  }
  return requireStaffProfile(client, staffId);
}

export async function updateOwnStaffProfile(
  client: PoolClient,
  accountId: string,
  patch: StaffWriteInput,
): Promise<StaffProfile> {
  const existing = await staffProfileForAccount(client, accountId);
  if (!existing) {
    throw new TenantAccessError(
      'PORTAL_STAFF_REQUIRED',
      'Staff portal needs a linked staff directory profile.',
    );
  }
  const safe: StaffWriteInput = {
    givenName: patch.givenName,
    familyName: patch.familyName,
    jobTitle: patch.jobTitle,
    department: patch.department,
    startedOn: patch.startedOn,
    phoneWhatsapp: patch.phoneWhatsapp,
    addressLine: patch.addressLine,
  };
  const updated = await updateStaffProfile(client, existing.id, safe, accountId);
  const displayName = `${updated.givenName} ${updated.familyName}`.trim().slice(0, 160);
  if (displayName) {
    await client.query(`UPDATE school_accounts SET display_name = $2 WHERE id = $1`, [
      accountId,
      displayName,
    ]);
  }
  return updated;
}

export async function assertAssignableStaff(
  client: PoolClient,
  staffId: string,
): Promise<StaffProfile> {
  const staff = await requireStaffProfile(client, staffId);
  if (staff.employmentStatus !== 'active') {
    throw new TenantAccessError('STAFF_INACTIVE', 'staff is not active');
  }
  if (!staff.accountId) {
    throw new TenantAccessError('STAFF_NO_ACCOUNT', 'staff must be linked to a teacher account');
  }
  if (staff.accountStatus !== 'active') {
    throw new TenantAccessError('STAFF_ACCOUNT_INACTIVE', 'linked account is not active');
  }
  const isTeacher = await accountHasRole(client, staff.accountId, 'teacher');
  if (!isTeacher) {
    throw new TenantAccessError('STAFF_NOT_TEACHER', 'linked account must have the teacher role');
  }
  return staff;
}
