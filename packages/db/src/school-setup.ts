import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

export interface SchoolProfile {
  displayName: string;
  legalName: string | null;
  schoolCode: string | null;
  phone: string | null;
  email: string | null;
  addressLine1: string | null;
  city: string | null;
  stateRegion: string | null;
  countryCode: string;
  motto: string | null;
  logoDocumentId: string | null;
  updatedAt: string;
}

export type SetupStepCode = 'school_profile' | 'academic_year' | 'campus' | 'staff_directory';

/** Time-sensitive reminder colour for incomplete / deferred stages. */
export type SetupUrgency = 'green' | 'orange' | 'red';

export interface SetupChecklistItem {
  code: SetupStepCode;
  title: string;
  status: 'complete' | 'incomplete' | 'deferred';
  requiredForPilot: boolean;
  detail: string;
  /** Green = on track / done · Orange = due soon · Red = overdue. */
  urgency: SetupUrgency;
  urgencyLabel: string;
  /** Whole days since school onboarding clock started (account provision). */
  daysOpen: number;
}

const PROFILE_ALLOWLIST = [
  'displayName',
  'legalName',
  'schoolCode',
  'phone',
  'email',
  'addressLine1',
  'city',
  'stateRegion',
  'countryCode',
  'motto',
  'logoDocumentId',
] as const;

export type ProfilePatch = {
  displayName?: string | undefined;
  legalName?: string | null | undefined;
  schoolCode?: string | null | undefined;
  phone?: string | null | undefined;
  email?: string | null | undefined;
  addressLine1?: string | null | undefined;
  city?: string | null | undefined;
  stateRegion?: string | null | undefined;
  countryCode?: string | null | undefined;
  motto?: string | null | undefined;
  logoDocumentId?: string | null | undefined;
};

function mapProfile(row: Record<string, unknown> | undefined): SchoolProfile | null {
  if (!row) return null;
  return {
    displayName: String(row.display_name),
    legalName: row.legal_name == null ? null : String(row.legal_name),
    schoolCode: row.school_code == null ? null : String(row.school_code),
    phone: row.phone == null ? null : String(row.phone),
    email: row.email == null ? null : String(row.email),
    addressLine1: row.address_line1 == null ? null : String(row.address_line1),
    city: row.city == null ? null : String(row.city),
    stateRegion: row.state_region == null ? null : String(row.state_region),
    countryCode: String(row.country_code ?? 'NG'),
    motto: row.motto == null ? null : String(row.motto),
    logoDocumentId: row.logo_document_id == null ? null : String(row.logo_document_id),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

export async function getSchoolProfile(client: PoolClient): Promise<SchoolProfile | null> {
  const result = await client.query(`SELECT * FROM school_profile WHERE id = 1`);
  return mapProfile(result.rows[0] as Record<string, unknown> | undefined);
}

export async function upsertSchoolProfile(
  client: PoolClient,
  accountId: string,
  patch: ProfilePatch,
): Promise<SchoolProfile> {
  for (const key of Object.keys(patch)) {
    if (!PROFILE_ALLOWLIST.includes(key as (typeof PROFILE_ALLOWLIST)[number])) {
      throw new TenantAccessError('PROFILE_FIELD_FORBIDDEN', `Field not allowed: ${key}`);
    }
  }

  const displayName = String(patch.displayName ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!displayName || displayName.length > 200) {
    throw new TenantAccessError('PROFILE_INVALID', 'displayName is required (max 200)');
  }

  function cleanText(value: string | null | undefined, max: number): string | null {
    if (value == null) return null;
    const cleaned = String(value)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return null;
    return cleaned.slice(0, max);
  }

  function cleanCode(value: string | null | undefined): string | null {
    if (value == null) return null;
    const cleaned = String(value)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 32);
    return cleaned || null;
  }

  function cleanPhone(value: string | null | undefined): string | null {
    if (value == null) return null;
    const cleaned = String(value)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim()
      .replace(/[^\d+()\-\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    return cleaned || null;
  }

  function cleanEmail(value: string | null | undefined): string | null {
    const cleaned = cleanText(value, 254);
    return cleaned ? cleaned.toLowerCase() : null;
  }

  if (patch.countryCode != null && !/^[A-Z]{2}$/.test(String(patch.countryCode))) {
    throw new TenantAccessError('PROFILE_INVALID', 'countryCode must be ISO-3166 alpha-2');
  }
  const emailCandidate =
    patch.email !== undefined ? cleanEmail(patch.email) : undefined;
  if (emailCandidate != null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCandidate)) {
    throw new TenantAccessError('PROFILE_INVALID', 'email format invalid');
  }
  const codeCandidate =
    patch.schoolCode !== undefined ? cleanCode(patch.schoolCode) : undefined;
  if (codeCandidate != null && !/^[A-Z0-9][A-Z0-9-]{0,31}$/.test(codeCandidate)) {
    throw new TenantAccessError('PROFILE_INVALID', 'schoolCode format invalid');
  }

  const existing = await getSchoolProfile(client);
  const next = {
    displayName,
    legalName:
      patch.legalName !== undefined
        ? cleanText(patch.legalName, 200)
        : (existing?.legalName ?? null),
    schoolCode:
      patch.schoolCode !== undefined ? (codeCandidate ?? null) : (existing?.schoolCode ?? null),
    phone:
      patch.phone !== undefined ? cleanPhone(patch.phone) : (existing?.phone ?? null),
    email:
      patch.email !== undefined ? (emailCandidate ?? null) : (existing?.email ?? null),
    addressLine1:
      patch.addressLine1 !== undefined
        ? cleanText(patch.addressLine1, 200)
        : (existing?.addressLine1 ?? null),
    city:
      patch.city !== undefined ? cleanText(patch.city, 100) : (existing?.city ?? null),
    stateRegion:
      patch.stateRegion !== undefined
        ? cleanText(patch.stateRegion, 100)
        : (existing?.stateRegion ?? null),
    countryCode: String(
      patch.countryCode !== undefined ? patch.countryCode : (existing?.countryCode ?? 'NG'),
    ).toUpperCase(),
    motto:
      patch.motto !== undefined ? cleanText(patch.motto, 200) : (existing?.motto ?? null),
    logoDocumentId:
      patch.logoDocumentId !== undefined
        ? patch.logoDocumentId
        : (existing?.logoDocumentId ?? null),
  };

  await client.query(
    `INSERT INTO school_profile (
       id, display_name, legal_name, school_code, phone, email,
       address_line1, city, state_region, country_code, motto, logo_document_id, updated_at, updated_by
     ) VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now(),$12)
     ON CONFLICT (id) DO UPDATE SET
       display_name = EXCLUDED.display_name,
       legal_name = EXCLUDED.legal_name,
       school_code = EXCLUDED.school_code,
       phone = EXCLUDED.phone,
       email = EXCLUDED.email,
       address_line1 = EXCLUDED.address_line1,
       city = EXCLUDED.city,
       state_region = EXCLUDED.state_region,
       country_code = EXCLUDED.country_code,
       motto = EXCLUDED.motto,
       logo_document_id = EXCLUDED.logo_document_id,
       updated_at = now(),
       updated_by = EXCLUDED.updated_by`,
    [
      next.displayName,
      next.legalName,
      next.schoolCode,
      next.phone,
      next.email,
      next.addressLine1,
      next.city,
      next.stateRegion,
      next.countryCode,
      next.motto,
      next.logoDocumentId,
      accountId,
    ],
  );

  const saved = await getSchoolProfile(client);
  if (!saved) throw new TenantAccessError('PROFILE_PERSIST_FAILED', 'Profile not saved');
  return saved;
}

export async function createAcademicYear(
  client: PoolClient,
  accountId: string,
  input: { name: string; startsOn: string; endsOn: string },
): Promise<{ id: string; name: string }> {
  const name = input.name.trim();
  if (!name || name.length > 100) {
    throw new TenantAccessError('ACADEMIC_YEAR_INVALID', 'name required');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO academic_years (id, name, starts_on, ends_on, status, created_by)
       VALUES ($1,$2,$3::date,$4::date,'draft',$5)`,
      [id, name, input.startsOn, input.endsOn, accountId],
    );
  } catch {
    throw new TenantAccessError('ACADEMIC_YEAR_INVALID', 'Could not create academic year');
  }
  return { id, name };
}

export async function countAcademicYears(client: PoolClient): Promise<number> {
  const result = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM academic_years`,
  );
  return Number(result.rows[0]?.c ?? 0);
}

function profileComplete(profile: SchoolProfile | null): boolean {
  if (!profile) return false;
  return Boolean(
    profile.displayName.trim() &&
    profile.schoolCode?.trim() &&
    (profile.phone?.trim() || profile.email?.trim()),
  );
}

function daysBetween(from: Date, to: Date): number {
  const ms = to.getTime() - from.getTime();
  return Math.max(0, Math.floor(ms / (24 * 60 * 60 * 1000)));
}

/**
 * Target A reminder bands for incomplete setup stages (not contractual SLA).
 * Required: green under 3d · orange 3–6d · red 7d+
 * Optional: green under 14d · orange thereafter (never red)
 * Deferred: orange while deferral is future · red if deferral expired
 */
export function computeSetupUrgency(input: {
  status: 'complete' | 'incomplete' | 'deferred';
  requiredForPilot: boolean;
  daysOpen: number;
  deferredUntil: Date | null;
  now?: Date;
}): { urgency: SetupUrgency; urgencyLabel: string } {
  const now = input.now ?? new Date();
  if (input.status === 'complete') {
    return { urgency: 'green', urgencyLabel: 'Completed — no action needed' };
  }

  if (input.status === 'deferred') {
    if (input.deferredUntil && input.deferredUntil.getTime() > now.getTime()) {
      const left = daysBetween(now, input.deferredUntil);
      return {
        urgency: 'orange',
        urgencyLabel: `Deferred — revisit in ${left} day${left === 1 ? '' : 's'}`,
      };
    }
    return {
      urgency: 'red',
      urgencyLabel: 'Deferral ended — complete this stage now',
    };
  }

  // incomplete
  if (!input.requiredForPilot) {
    if (input.daysOpen < 14) {
      return {
        urgency: 'green',
        urgencyLabel: `Optional — fine for now (${input.daysOpen}d since school opened)`,
      };
    }
    return {
      urgency: 'orange',
      urgencyLabel: `Optional reminder — open ${input.daysOpen} days; add staff when ready`,
    };
  }

  if (input.daysOpen < 3) {
    return {
      urgency: 'green',
      urgencyLabel: `On track — complete soon (${input.daysOpen}d open)`,
    };
  }
  if (input.daysOpen < 7) {
    return {
      urgency: 'orange',
      urgencyLabel: `Due soon — open ${input.daysOpen} days; finish this week`,
    };
  }
  return {
    urgency: 'red',
    urgencyLabel: `Overdue — open ${input.daysOpen} days; complete immediately`,
  };
}

async function schoolOnboardingStartedAt(client: PoolClient): Promise<Date> {
  const row = await client.query<{ started: Date | null }>(
    `SELECT least(
       (SELECT min(created_at) FROM school_accounts),
       (SELECT min(created_at) FROM campuses)
     ) AS started`,
  );
  const started = row.rows[0]?.started;
  return started ? new Date(started) : new Date();
}

/** True when every pilot-required SETUP-01 stage is complete (staff stays optional). */
export function isSetupComplete(checklist: SetupChecklistItem[]): boolean {
  return checklist.every((item) => !item.requiredForPilot || item.status === 'complete');
}

export async function getSetupChecklist(client: PoolClient): Promise<SetupChecklistItem[]> {
  const profile = await getSchoolProfile(client);
  const yearCount = await countAcademicYears(client);
  const campusCountResult = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM campuses`,
  );
  const campusCount = Number(campusCountResult.rows[0]?.c ?? 0);
  const defaultCampusResult = await client.query<{ name: string }>(
    `SELECT name FROM campuses WHERE is_default = true LIMIT 1`,
  );
  const defaultCampus = defaultCampusResult.rows[0]?.name ?? null;
  const staffCountResult = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM staff_profiles`,
  );
  const staffCount = Number(staffCountResult.rows[0]?.c ?? 0);
  const deferrals = await client.query<{ step_code: string; deferred_until: Date | null }>(
    `SELECT step_code, deferred_until FROM setup_step_deferrals`,
  );
  const deferred = new Map(deferrals.rows.map((r) => [r.step_code, r.deferred_until] as const));
  const startedAt = await schoolOnboardingStartedAt(client);
  const daysOpen = daysBetween(startedAt, new Date());

  function enrich(
    partial: Omit<SetupChecklistItem, 'urgency' | 'urgencyLabel' | 'daysOpen'>,
  ): SetupChecklistItem {
    const deferredUntil = deferred.get(partial.code) ?? null;
    const { urgency, urgencyLabel } = computeSetupUrgency({
      status: partial.status,
      requiredForPilot: partial.requiredForPilot,
      daysOpen,
      deferredUntil: deferredUntil ? new Date(deferredUntil) : null,
    });
    return { ...partial, urgency, urgencyLabel, daysOpen };
  }

  const items: SetupChecklistItem[] = [
    enrich({
      code: 'school_profile',
      title: 'School profile',
      requiredForPilot: true,
      status: profileComplete(profile)
        ? 'complete'
        : deferred.has('school_profile')
          ? 'deferred'
          : 'incomplete',
      detail: profileComplete(profile)
        ? 'Display name, school code and contact details saved.'
        : 'Add display name, school code and at least one contact channel.',
    }),
    enrich({
      code: 'academic_year',
      title: 'Academic year',
      requiredForPilot: true,
      status:
        yearCount > 0 ? 'complete' : deferred.has('academic_year') ? 'deferred' : 'incomplete',
      detail:
        yearCount > 0
          ? `${yearCount} academic year(s) configured.`
          : 'Create at least one academic year with valid dates.',
    }),
    enrich({
      code: 'campus',
      title: 'Campus structure',
      requiredForPilot: true,
      status: campusCount > 0 ? 'complete' : deferred.has('campus') ? 'deferred' : 'incomplete',
      detail:
        campusCount > 0
          ? `${campusCount} campus(es) configured${defaultCampus ? ` (default: ${defaultCampus})` : ''}.`
          : 'Create at least one campus (a default campus is created on migration).',
    }),
    enrich({
      code: 'staff_directory',
      title: 'Staff directory',
      requiredForPilot: false,
      status:
        staffCount > 0 ? 'complete' : deferred.has('staff_directory') ? 'deferred' : 'incomplete',
      detail:
        staffCount > 0
          ? `${staffCount} staff profile(s) on file.`
          : 'Staff directory is optional for early setup.',
    }),
  ];
  return items;
}

export async function accountHasRole(
  client: PoolClient,
  accountId: string,
  roleId: string,
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM account_roles WHERE account_id = $1 AND role_id = $2`,
    [accountId, roleId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function listAccountRoles(client: PoolClient, accountId: string): Promise<string[]> {
  const result = await client.query<{ role_id: string }>(
    `SELECT role_id FROM account_roles WHERE account_id = $1 ORDER BY role_id`,
    [accountId],
  );
  return result.rows.map((r) => r.role_id);
}

export async function getAccountSummary(
  client: PoolClient,
  accountId: string,
): Promise<{
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  mfaEnabled: boolean;
} | null> {
  const result = await client.query<{
    id: string;
    email_normalized: string;
    display_name: string;
    status: string;
    mfa_enabled: boolean;
  }>(
    `SELECT id, email_normalized, display_name, status, mfa_enabled FROM school_accounts WHERE id = $1`,
    [accountId],
  );
  const row = result.rows[0];
  if (!row || row.status !== 'active') return null;
  const roles = await listAccountRoles(client, accountId);
  return {
    id: row.id,
    email: row.email_normalized,
    displayName: row.display_name,
    roles,
    mfaEnabled: Boolean(row.mfa_enabled),
  };
}
