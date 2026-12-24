/**
 * Idempotent local acceptance fixtures (OD-43 synthetic only).
 *
 * - Refuses non-loopback / non-school_control control DB targets.
 * - Does not drop databases; provisions missing schools only.
 * - Rotates temporary passwords + MFA secrets each successful run and writes them
 *   outside the repository (never print secret values).
 *
 * Usage:
 *   pnpm seed:local-acceptance
 *   pnpm seed:local-acceptance -- --dry-run
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import pg, { type Pool, type PoolClient } from 'pg';
import { applyMigrations } from '../migrate.js';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import { TenantProvisioner } from '../provisioning.js';
import { healInlineTenantSecretRef } from '../tenant-secret-ref.js';
import { TenantRegistry, type TenantRecord } from '../registry.js';
import { createSchoolAccount, normalizeEmail } from '../school-auth.js';
import { activateMfaForTests } from '../mfa.js';
import {
  createPlatformAccount,
  normalizePlatformEmail,
} from '../platform-auth.js';
import { activatePlatformMfaForTests } from '../platform-mfa.js';
import { hashPassword } from '../password.js';
import { TenantAccessError } from '../errors.js';
import { newId } from '../migrate.js';
import { createStaffProfile, staffProfileForAccount } from '../staff.js';
import { createStudentDirect } from '../admissions.js';
import { createFormTeacherAssignment } from '../assignments.js';
import { createClassGroup } from '../academics.js';
import { createPayrollEntry } from '../payroll.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const SCHOOL_A = {
  slug: 'local-accept-a',
  displayName: 'Local Accept School A',
  primaryHost: 'accept-a.lab.localhost',
} as const;
const SCHOOL_B = {
  slug: 'local-accept-b',
  displayName: 'Local Accept School B',
  primaryHost: 'accept-b.lab.localhost',
} as const;

const PLATFORM_EMAIL = 'platform.admin@local-accept.test';
const SHARED_ADMIN_EMAIL = 'school.admin@local-accept.test';
const TEACHER_EMAIL = 'teacher@local-accept.test';
const PARENT_EMAIL = 'parent@local-accept.test';
const STUDENT_EMAIL = 'student@local-accept.test';

/** Implemented school staff roles that already exist in `roles` (not invented). */
const EXTRA_SCHOOL_A_ROLES: Array<{
  key: string;
  roleId: string;
  email: string;
  displayName: string;
  givenName: string;
  familyName: string;
  jobTitle: string;
}> = [
  {
    key: 'schoolABursar',
    roleId: 'bursar',
    email: 'bursar@local-accept.test',
    displayName: 'Local Accept Bursar',
    givenName: 'Bisi',
    familyName: 'Adewale',
    jobTitle: 'Bursar',
  },
  {
    key: 'schoolAAccounts',
    roleId: 'accounts',
    email: 'accounts@local-accept.test',
    displayName: 'Local Accept Accounts',
    givenName: 'Chidi',
    familyName: 'Okoro',
    jobTitle: 'Accounts officer',
  },
  {
    key: 'schoolAHealthOfficer',
    roleId: 'health_officer',
    email: 'health@local-accept.test',
    displayName: 'Local Accept Health Officer',
    givenName: 'Ngozi',
    familyName: 'Eze',
    jobTitle: 'Health officer',
  },
  {
    key: 'schoolALibrarian',
    roleId: 'librarian',
    email: 'librarian@local-accept.test',
    displayName: 'Local Accept Librarian',
    givenName: 'Halima',
    familyName: 'Bello',
    jobTitle: 'Librarian',
  },
  {
    key: 'schoolAHouseMaster',
    roleId: 'house_master',
    email: 'housemaster@local-accept.test',
    displayName: 'Local Accept House Master',
    givenName: 'Kunle',
    familyName: 'Ajayi',
    jobTitle: 'House master',
  },
  {
    key: 'schoolAStorekeeper',
    roleId: 'storekeeper',
    email: 'storekeeper@local-accept.test',
    displayName: 'Local Accept Storekeeper',
    givenName: 'Titi',
    familyName: 'Lawal',
    jobTitle: 'Storekeeper',
  },
  {
    key: 'schoolADriver',
    roleId: 'driver',
    email: 'driver@local-accept.test',
    displayName: 'Local Accept Driver',
    givenName: 'Yusuf',
    familyName: 'Ibrahim',
    jobTitle: 'Driver',
  },
  {
    key: 'schoolABusCoordinator',
    roleId: 'bus_coordinator',
    email: 'buscoord@local-accept.test',
    displayName: 'Local Accept Bus Coordinator',
    givenName: 'Amaka',
    familyName: 'Nwosu',
    jobTitle: 'Bus coordinator',
  },
];

function loadDotEnv(): void {
  const file = join(root, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const k = t.slice(0, i);
    const v = t.slice(i + 1);
    if (!(k in process.env)) process.env[k] = v;
  }
}

function synthPassword(label: string): string {
  return `La-${label}-${randomBytes(12).toString('base64url')}!9`;
}

function credentialsDir(): string {
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA;
    if (!base) throw new Error('LOCALAPPDATA is required on Windows for private credential storage');
    return join(base, 'MySkolOS', 'local-acceptance');
  }
  const base = process.env.XDG_CONFIG_HOME || join(process.env.HOME || '', '.config');
  return join(base, 'MySkolOS', 'local-acceptance');
}

function resolveCredentialsOutput(): { outDir: string; outFile: string } {
  const demoPath = process.env.DEMO_CREDENTIALS_PATH?.trim();
  if (demoPath) {
    const outFile = demoPath.endsWith('.json') ? demoPath : join(demoPath, 'credentials.json');
    return { outDir: dirname(outFile), outFile };
  }
  const outDir = credentialsDir();
  return { outDir, outFile: join(outDir, 'credentials.json') };
}

function pgDatabaseName(url: string): string {
  const u = new URL(url);
  return decodeURIComponent((u.pathname || '').replace(/^\//, '') || '');
}

function assertLocalControlTarget(controlUrl: string, adminUrl: string): void {
  const control = parsePgUrl(controlUrl);
  const admin = parsePgUrl(adminUrl);
  const demoVps =
    process.env.DEMO_VPS_SEED === '1' &&
    process.env.DEMO_SEED_SYNTHETIC_ACK === 'I_ACCEPT_SYNTHETIC_DEMO_ONLY';

  if (demoVps) {
    const dbName = pgDatabaseName(controlUrl);
    if (dbName !== 'school_control') {
      throw new Error(
        `REFUSED: control database must be school_control (got ${dbName || '(empty)'})`,
      );
    }
    const allowed = new Set(['127.0.0.1', 'localhost', '::1', 'postgres']);
    if (!allowed.has(control.host.toLowerCase()) || !allowed.has(admin.host.toLowerCase())) {
      throw new Error(
        'REFUSED: demo VPS seed allows control/admin hosts postgres or loopback only',
      );
    }
    return;
  }

  const loopback = new Set(['127.0.0.1', 'localhost', '::1']);
  if (!loopback.has(control.host.toLowerCase()) || !loopback.has(admin.host.toLowerCase())) {
    throw new Error(
      'REFUSED: CONTROL_DATABASE_URL / LOCAL_PG_ADMIN_URL must target loopback (127.0.0.1/localhost)',
    );
  }
  const dbName = pgDatabaseName(controlUrl);
  if (dbName !== 'school_control') {
    throw new Error(
      `REFUSED: control database must be school_control (got ${dbName || '(empty)'}) — local acceptance only`,
    );
  }
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_ACCEPTANCE_SEED !== '1') {
    throw new Error(
      'REFUSED: NODE_ENV=production without ALLOW_LOCAL_ACCEPTANCE_SEED=1 (local synthetic seed only)',
    );
  }
}

async function findBySlug(controlPool: Pool, slug: string): Promise<TenantRecord | null> {
  const result = await controlPool.query(
    `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
     FROM tenants WHERE slug = $1`,
    [slug],
  );
  if (!result.rowCount) return null;
  const row = result.rows[0] as Record<string, unknown>;
  return {
    id: String(row.id),
    slug: String(row.slug),
    displayName: String(row.display_name),
    lifecycleState: String(row.lifecycle_state) as TenantRecord['lifecycleState'],
    primaryHost: String(row.primary_host),
    dbName: String(row.db_name),
    dbRole: String(row.db_role),
    secretRef: String(row.secret_ref),
    schemaVersion: row.schema_version == null ? null : String(row.schema_version),
  };
}

async function ensureSchool(
  provisioner: TenantProvisioner,
  controlPool: Pool,
  spec: { slug: string; displayName: string; primaryHost: string },
  dryRun: boolean,
): Promise<{ tenant: TenantRecord; created: boolean }> {
  let existing = await findBySlug(controlPool, spec.slug);
  if (existing) {
    if (existing.lifecycleState !== 'ACTIVE') {
      throw new Error(
        `Tenant ${spec.slug} exists but lifecycle is ${existing.lifecycleState} — fix manually; seed will not mutate lifecycle`,
      );
    }
    if (existing.primaryHost !== spec.primaryHost) {
      throw new Error(
        `Tenant ${spec.slug} host mismatch: DB has ${existing.primaryHost}, expected ${spec.primaryHost}`,
      );
    }
    const healedRef = healInlineTenantSecretRef(spec.slug, existing.secretRef);
    if (healedRef) {
      await controlPool.query(`UPDATE tenants SET secret_ref = $2, updated_at = now() WHERE id = $1`, [
        existing.id,
        healedRef,
      ]);
      existing = { ...existing, secretRef: healedRef };
    }
    return { tenant: existing, created: false };
  }
  if (dryRun) {
    throw new Error(`dry-run: would provision ${spec.slug} at ${spec.primaryHost}`);
  }
  const tenant = await provisioner.provision({
    displayName: spec.displayName,
    slug: spec.slug,
    primaryHost: spec.primaryHost,
  });
  return { tenant, created: true };
}

async function ensureSchoolAccount(
  client: PoolClient,
  input: { email: string; password: string; displayName: string; roleId: string },
): Promise<{ id: string; created: boolean }> {
  const emailNormalized = normalizeEmail(input.email);
  const found = await client.query<{ id: string }>(
    `SELECT id FROM school_accounts WHERE email_normalized = $1`,
    [emailNormalized],
  );
  if (found.rows[0]) {
    const id = found.rows[0].id;
    const passwordHash = await hashPassword(input.password);
    await client.query(
      `UPDATE school_accounts
       SET password_hash = $1, display_name = $2, status = 'active', login_locked_at = NULL
       WHERE id = $3`,
      [passwordHash, input.displayName, id],
    );
    await client.query(`DELETE FROM login_attempts WHERE email_normalized = $1 AND success = false`, [
      emailNormalized,
    ]);
    await client.query(
      `INSERT INTO account_roles (account_id, role_id) VALUES ($1,$2)
       ON CONFLICT DO NOTHING`,
      [id, input.roleId],
    );
    return { id, created: false };
  }
  const created = await createSchoolAccount(client, input);
  return { id: created.id, created: true };
}

async function ensureSampleTeacherPayslip(
  client: PoolClient,
  adminAccountId: string,
  staffId: string,
): Promise<{ created: boolean }> {
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM payroll_entries WHERE staff_id = $1 LIMIT 1`,
    [staffId],
  );
  if (existing.rows[0]) return { created: false };
  await createPayrollEntry(client, adminAccountId, {
    periodMonth: '2026-10',
    staffId,
    grossKobo: 250_000_00,
    deductions: [{ amountKobo: 5_000_00, description: 'Union dues (synthetic lab sample)' }],
    comments: 'Target A sample payslip posted by school owner for teacher preview.',
  });
  return { created: true };
}

async function ensureLinkedStaffProfile(
  client: PoolClient,
  actorId: string,
  accountId: string,
  names: { givenName: string; familyName: string; jobTitle: string },
): Promise<string> {
  const existing = await staffProfileForAccount(client, accountId);
  if (existing) return existing.id;
  const created = await createStaffProfile(client, actorId, {
    accountId,
    givenName: names.givenName,
    familyName: names.familyName,
    jobTitle: names.jobTitle,
    startedOn: '2026-09-01',
  });
  return created.id;
}

async function ensureYearAndClass(
  client: PoolClient,
  actorId: string,
): Promise<{ yearId: string; classId: string; startsOn: string; endsOn: string }> {
  let year = await client.query<{
    id: string;
    starts_on: Date | string;
    ends_on: Date | string;
  }>(
    `SELECT id, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on
     FROM academic_years
     WHERE name = '2026/2027 Academic Year' LIMIT 1`,
  );
  if (!year.rows[0]) {
    year = await client.query(
      `SELECT id, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on
       FROM academic_years WHERE is_current = true LIMIT 1`,
    );
  }
  if (!year.rows[0]) {
    const id = newId();
    await client.query(
      `INSERT INTO academic_years (id, name, starts_on, ends_on, status, is_current, created_by)
       VALUES ($1,'2026/2027 Academic Year','2026-09-01','2027-07-31','active',true,$2)`,
      [id, actorId],
    );
    year = await client.query(
      `SELECT id, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on
       FROM academic_years WHERE id = $1`,
      [id],
    );
  }
  const yearId = String(year.rows[0]!.id);
  const startsOn = String(year.rows[0]!.starts_on);
  const endsOn = String(year.rows[0]!.ends_on);

  let campus = await client.query<{ id: string }>(
    `SELECT id FROM campuses WHERE status = 'active' ORDER BY is_default DESC LIMIT 1`,
  );
  if (!campus.rows[0]) {
    const campusId = newId();
    await client.query(
      `INSERT INTO campuses (id, name, code, is_default, status, created_by)
       VALUES ($1,'Main campus','MAIN',true,'active',$2)`,
      [campusId, actorId],
    );
    campus = { rows: [{ id: campusId }], rowCount: 1 } as typeof campus;
  }

  let grade = await client.query<{ id: string }>(
    `SELECT id FROM grade_levels WHERE code = 'JSS1-LA' LIMIT 1`,
  );
  if (!grade.rows[0]) {
    const gid = newId();
    await client.query(
      `INSERT INTO grade_levels (id, code, display_name, education_stage, sequence_no, created_by)
       VALUES ($1,'JSS1-LA','JSS 1','JSS',8,$2)
       ON CONFLICT DO NOTHING`,
      [gid, actorId],
    );
    grade = await client.query(`SELECT id FROM grade_levels WHERE code = 'JSS1-LA' LIMIT 1`);
    if (!grade.rows[0]) {
      grade = await client.query(`SELECT id FROM grade_levels ORDER BY sequence_no ASC LIMIT 1`);
    }
  }
  if (!grade.rows[0]) {
    throw new Error('Could not ensure a grade level for local-acceptance class');
  }

  let klass = await client.query<{ id: string }>(
    `SELECT id FROM class_groups
     WHERE academic_year_id = $1 AND name = 'JSS 1A' AND status = 'active'
     LIMIT 1`,
    [yearId],
  );
  if (!klass.rows[0]) {
    const created = await createClassGroup(client, actorId, {
      academicYearId: yearId,
      gradeLevelId: String(grade.rows[0].id),
      name: 'JSS 1A',
      campusId: String(campus.rows[0]!.id),
    });
    return { yearId, classId: created.id, startsOn, endsOn };
  }
  return { yearId, classId: String(klass.rows[0].id), startsOn, endsOn };
}

async function ensureFormTeacher(
  client: PoolClient,
  actorId: string,
  staffProfileId: string,
  classGroupId: string,
  startsOn: string,
  endsOn: string,
): Promise<void> {
  const hit = await client.query(
    `SELECT 1 FROM form_teacher_assignments
     WHERE staff_profile_id = $1 AND class_group_id = $2 AND status = 'active'
     LIMIT 1`,
    [staffProfileId, classGroupId],
  );
  if (hit.rows[0]) return;
  try {
    await createFormTeacherAssignment(client, actorId, {
      staffProfileId,
      classGroupId,
      startsOn,
      endsOn,
    });
  } catch (err) {
    if (err instanceof TenantAccessError && err.code === 'FORM_TEACHER_CONFLICT') return;
    throw err;
  }
}

async function ensurePortalLinks(
  client: PoolClient,
  actorId: string,
  input: {
    parentAccountId: string;
    studentAccountId: string;
    academicYearId: string;
    classGroupId: string;
  },
): Promise<void> {
  let pupil = await client.query<{ id: string }>(
    `SELECT id FROM student_profiles WHERE family_name = 'AcceptPortal' LIMIT 1`,
  );
  if (!pupil.rows[0]) {
    const created = await createStudentDirect(client, actorId, {
      givenName: 'Ada',
      familyName: 'AcceptPortal',
      dateOfBirth: '2014-04-12',
      gender: 'female',
      academicYearId: input.academicYearId,
      classGroupId: input.classGroupId,
      guardian: {
        givenName: 'Local',
        familyName: 'AcceptParent',
        relationship: 'mother',
        email: PARENT_EMAIL,
      },
    });
    pupil = { rows: [{ id: created.student.id }], rowCount: 1 } as typeof pupil;
  }
  const studentId = String(pupil.rows[0]!.id);
  await client.query(
    `UPDATE student_profiles SET account_id = $2
     WHERE id = $1 AND (account_id IS NULL OR account_id = $2)`,
    [studentId, input.studentAccountId],
  );
  const guardian = await client.query<{ id: string }>(
    `SELECT g.id FROM guardians g
     JOIN student_guardian_links l ON l.guardian_id = g.id
     WHERE l.student_id = $1
     LIMIT 1`,
    [studentId],
  );
  if (guardian.rows[0]) {
    await client.query(
      `UPDATE guardians SET account_id = $2
       WHERE id = $1 AND (account_id IS NULL OR account_id = $2)`,
      [guardian.rows[0].id, input.parentAccountId],
    );
  }
}

async function ensurePlatformAccount(
  controlPool: Pool,
  input: { email: string; password: string },
): Promise<{ id: string; created: boolean }> {
  const emailNormalized = normalizePlatformEmail(input.email);
  const found = await controlPool.query<{ id: string }>(
    `SELECT id FROM platform_accounts WHERE email_normalized = $1`,
    [emailNormalized],
  );
  if (found.rows[0]) {
    const id = found.rows[0].id;
    const passwordHash = await hashPassword(input.password);
    await controlPool.query(
      `UPDATE platform_accounts
       SET password_hash = $1, status = 'active'
       WHERE id = $2`,
      [passwordHash, id],
    );
    return { id, created: false };
  }
  const client = await controlPool.connect();
  try {
    const created = await createPlatformAccount(client, input);
    return { id: created.id, created: true };
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  loadDotEnv();
  const dryRun = process.argv.includes('--dry-run');
  const webPort = process.env.LOCAL_ACCEPT_WEB_PORT || process.env.PLAYWRIGHT_WEB_PORT || '3000';
  const apiPort = process.env.LOCAL_ACCEPT_API_PORT || '4000';

  const controlUrl =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const adminUrl =
    process.env.LOCAL_PG_ADMIN_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
  assertLocalControlTarget(controlUrl, adminUrl);

  const demoVpsSeed = process.env.DEMO_VPS_SEED === '1';
  const schoolASpec = {
    ...SCHOOL_A,
    primaryHost:
      (demoVpsSeed ? process.env.DEMO_SCHOOL_A_PRIMARY_HOST?.trim() : undefined) ||
      SCHOOL_A.primaryHost,
  };
  const schoolBSpec = {
    ...SCHOOL_B,
    primaryHost:
      (demoVpsSeed ? process.env.DEMO_SCHOOL_B_PRIMARY_HOST?.trim() : undefined) ||
      SCHOOL_B.primaryHost,
  };
  const seedSchoolB =
    !demoVpsSeed || Boolean(process.env.DEMO_SCHOOL_B_PRIMARY_HOST?.trim());
  if (demoVpsSeed) {
    if (!process.env.DEMO_SCHOOL_A_PRIMARY_HOST?.trim()) {
      throw new Error('DEMO_SCHOOL_A_PRIMARY_HOST is required when DEMO_VPS_SEED=1');
    }
    if (!process.env.TRUSTED_HOST_SUFFIX?.trim()) {
      const parts = schoolASpec.primaryHost.split('.');
      if (parts.length >= 2) {
        process.env.TRUSTED_HOST_SUFFIX = `.${parts.slice(-2).join('.')}`;
      }
    }
  }

  const encryptionKey = process.env.APP_ENCRYPTION_KEY;
  if (!encryptionKey || encryptionKey.length < 16) {
    throw new Error('APP_ENCRYPTION_KEY must be set in .env for MFA secret sealing');
  }

  process.env.TRUSTED_HOST_SUFFIX = process.env.TRUSTED_HOST_SUFFIX || '.localhost';

  const controlPool = new pg.Pool({ connectionString: controlUrl, max: 5 });
  await applyMigrations(controlPool, 'control');

  const { host, port } = parsePgUrl(controlUrl);
  const registry = new TenantRegistry(controlPool);
  const provisioner = new TenantProvisioner({
    controlPool,
    adminUrl,
    trustedHostSuffix: process.env.TRUSTED_HOST_SUFFIX,
  });
  const connections = new TenantConnectionManager({
    poolCacheMax: 10,
    maxPerTenant: 2,
    idleTimeoutMs: 10_000,
    connectionTimeoutMs: 5_000,
    pgHost: host,
    pgPort: port,
  });

  const passwordPlatform = synthPassword('plat');
  const passwordAdminA = synthPassword('adminA');
  const passwordAdminB = synthPassword('adminB');
  const passwordTeacher = synthPassword('teach');
  const passwordParent = synthPassword('parent');
  const passwordStudent = synthPassword('stud');
  const extraPasswords = Object.fromEntries(
    EXTRA_SCHOOL_A_ROLES.map((r) => [r.key, synthPassword(r.roleId)]),
  ) as Record<string, string>;

  try {
    const a = await ensureSchool(provisioner, controlPool, schoolASpec, dryRun);
    const b = seedSchoolB
      ? await ensureSchool(provisioner, controlPool, schoolBSpec, dryRun)
      : undefined;
    void registry;

    const platform = await ensurePlatformAccount(controlPool, {
      email: PLATFORM_EMAIL,
      password: passwordPlatform,
    });
    const platformClient = await controlPool.connect();
    let platformMfa: { secretBase32: string };
    try {
      platformMfa = await activatePlatformMfaForTests(platformClient, {
        accountId: platform.id,
        encryptionKey,
        emailLabel: PLATFORM_EMAIL,
      });
    } finally {
      platformClient.release();
    }

    const adminA = await connections.withTenantClient(a.tenant, (client) =>
      ensureSchoolAccount(client, {
        email: SHARED_ADMIN_EMAIL,
        password: passwordAdminA,
        displayName: 'Local Accept Admin A',
        roleId: 'school_admin',
      }),
    );
    const mfaAdminA = await connections.withTenantClient(a.tenant, (client) =>
      activateMfaForTests(client, {
        accountId: adminA.id,
        encryptionKey,
        emailLabel: SHARED_ADMIN_EMAIL,
      }),
    );

    const teacherA = await connections.withTenantClient(a.tenant, (client) =>
      ensureSchoolAccount(client, {
        email: TEACHER_EMAIL,
        password: passwordTeacher,
        displayName: 'Local Accept Teacher A',
        roleId: 'teacher',
      }),
    );
    const mfaTeacher = await connections.withTenantClient(a.tenant, (client) =>
      activateMfaForTests(client, {
        accountId: teacherA.id,
        encryptionKey,
        emailLabel: TEACHER_EMAIL,
      }),
    );

    const parentA = await connections.withTenantClient(a.tenant, (client) =>
      ensureSchoolAccount(client, {
        email: PARENT_EMAIL,
        password: passwordParent,
        displayName: 'Local Accept Parent A',
        roleId: 'parent',
      }),
    );
    const mfaParent = await connections.withTenantClient(a.tenant, (client) =>
      activateMfaForTests(client, {
        accountId: parentA.id,
        encryptionKey,
        emailLabel: PARENT_EMAIL,
      }),
    );

    const studentA = await connections.withTenantClient(a.tenant, (client) =>
      ensureSchoolAccount(client, {
        email: STUDENT_EMAIL,
        password: passwordStudent,
        displayName: 'Local Accept Student A',
        roleId: 'student',
      }),
    );

    const extraAccounts: Record<
      string,
      { id: string; created: boolean; totpSecret: string; spec: (typeof EXTRA_SCHOOL_A_ROLES)[number] }
    > = {};
    for (const spec of EXTRA_SCHOOL_A_ROLES) {
      const acc = await connections.withTenantClient(a.tenant, (client) =>
        ensureSchoolAccount(client, {
          email: spec.email,
          password: extraPasswords[spec.key]!,
          displayName: spec.displayName,
          roleId: spec.roleId,
        }),
      );
      const mfa = await connections.withTenantClient(a.tenant, (client) =>
        activateMfaForTests(client, {
          accountId: acc.id,
          encryptionKey,
          emailLabel: spec.email,
        }),
      );
      extraAccounts[spec.key] = { ...acc, totpSecret: mfa.secretBase32, spec };
    }

    await connections.withTenantClient(a.tenant, async (client) => {
      const ctx = await ensureYearAndClass(client, adminA.id);
      const teacherStaffId = await ensureLinkedStaffProfile(client, adminA.id, teacherA.id, {
        givenName: 'Local',
        familyName: 'Teacher',
        jobTitle: 'Form teacher',
      });
      await ensureFormTeacher(
        client,
        adminA.id,
        teacherStaffId,
        ctx.classId,
        ctx.startsOn,
        ctx.endsOn,
      );
      await ensureSampleTeacherPayslip(client, adminA.id, teacherStaffId);
      for (const extra of Object.values(extraAccounts)) {
        await ensureLinkedStaffProfile(client, adminA.id, extra.id, {
          givenName: extra.spec.givenName,
          familyName: extra.spec.familyName,
          jobTitle: extra.spec.jobTitle,
        });
      }
      await ensurePortalLinks(client, adminA.id, {
        parentAccountId: parentA.id,
        studentAccountId: studentA.id,
        academicYearId: ctx.yearId,
        classGroupId: ctx.classId,
      });
    });

    const adminB = seedSchoolB && b
      ? await connections.withTenantClient(b.tenant, (client) =>
          ensureSchoolAccount(client, {
            email: SHARED_ADMIN_EMAIL,
            password: passwordAdminB,
            displayName: 'Local Accept Admin B',
            roleId: 'school_admin',
          }),
        )
      : null;
    const mfaAdminB = seedSchoolB && b && adminB
      ? await connections.withTenantClient(b.tenant, (client) =>
          activateMfaForTests(client, {
            accountId: adminB.id,
            encryptionKey,
            emailLabel: SHARED_ADMIN_EMAIL,
          }),
        )
      : null;

    const { outDir, outFile } = resolveCredentialsOutput();
    mkdirSync(outDir, { recursive: true });
    const readmeFile = join(outDir, 'README.txt');

    const schoolEntryUrl = (host: string) =>
      demoVpsSeed ? `https://${host}/welcome` : `http://${host}:${webPort}/login`;
    const platformEntryUrl = demoVpsSeed
      ? `${(process.env.APP_PUBLIC_URL || '').replace(/\/$/, '')}/platform/login`
      : `http://127.0.0.1:${webPort}/platform/login`;
    const apiBaseUrl = demoVpsSeed
      ? `${(process.env.API_PUBLIC_URL || process.env.APP_PUBLIC_URL || '').replace(/\/$/, '')}`
      : `http://127.0.0.1:${apiPort}`;

    const payload = {
      createdAt: new Date().toISOString(),
      purpose: demoVpsSeed
        ? 'MySkolOS demo VPS — synthetic schools only (PRODUCT-SPEC §1). Not real pupil data.'
        : 'MySkolOS local acceptance — synthetic only (OD-43). Do not use in production.',
      webPort,
      apiPort,
      frontendUrls: {
        platform: platformEntryUrl,
        schoolA: schoolEntryUrl(schoolASpec.primaryHost),
        schoolB: schoolEntryUrl(schoolBSpec.primaryHost),
      },
      apiBaseUrl,
      notes: {
        schoolOwner:
          'No distinct school_owner role; School Owner stays school_admin. No bursar maker-checker redesign (OD-40 Option A).',
        platformProvider:
          'No separate platform_provider role implemented; use platform admin + OD-13 support grants for school data.',
        guardianRole: 'Canonical role id is parent (parent/guardian).',
        portalLinks:
          'POR-01: student_profiles.account_id and guardians.account_id are seeded for parent@ and student@ on School A (synthetic Ada AcceptPortal + guardian).',
        formTeacher:
          'teacher@ has a staff profile and an active form_teacher assignment on JSS 1A (assignment, not a DB role).',
        samplePayslip:
          'School A teacher has one synthetic October 2026 payslip (owner-posted, not a live transfer).',
        mfa: 'TOTP already activated for fixtures. Enter code from authenticator using totpSecret (base32).',
        cheatSheet:
          'ROLE-LOGIN.txt in this folder lists URLs + emails + roles only. Passwords/TOTP stay in credentials.json (never git).',
      },
      rolesNotImplementedAsSeparateAccounts: [
        'school_owner (use school_admin)',
        'platform_provider / SaaS Ops (use platform admin + grants)',
        'form_teacher (assignment on teacher, not a distinct DB role)',
      ],
      accounts: {
        platformAdmin: {
          realm: 'platform',
          email: PLATFORM_EMAIL,
          password: passwordPlatform,
          totpSecret: platformMfa.secretBase32,
          loginUrl: platformEntryUrl,
          created: platform.created,
        },
        schoolAAdmin: {
          realm: 'school',
          tenantId: a.tenant.id,
          host: schoolASpec.primaryHost,
          role: 'school_admin',
          email: SHARED_ADMIN_EMAIL,
          password: passwordAdminA,
          totpSecret: mfaAdminA.secretBase32,
          loginUrl: schoolEntryUrl(schoolASpec.primaryHost),
          created: adminA.created,
          schoolCreated: a.created,
        },
        schoolATeacher: {
          realm: 'school',
          tenantId: a.tenant.id,
          host: schoolASpec.primaryHost,
          role: 'teacher',
          email: TEACHER_EMAIL,
          password: passwordTeacher,
          totpSecret: mfaTeacher.secretBase32,
          loginUrl: schoolEntryUrl(schoolASpec.primaryHost),
          created: teacherA.created,
        },
        schoolAParent: {
          realm: 'school',
          tenantId: a.tenant.id,
          host: schoolASpec.primaryHost,
          role: 'parent',
          email: PARENT_EMAIL,
          password: passwordParent,
          totpSecret: mfaParent.secretBase32,
          loginUrl: schoolEntryUrl(schoolASpec.primaryHost),
          created: parentA.created,
        },
        schoolAStudent: {
          realm: 'school',
          tenantId: a.tenant.id,
          host: schoolASpec.primaryHost,
          role: 'student',
          email: STUDENT_EMAIL,
          password: passwordStudent,
          loginUrl: schoolEntryUrl(schoolASpec.primaryHost),
          created: studentA.created,
        },
        ...(seedSchoolB && b && adminB && mfaAdminB
          ? {
              schoolBAdmin: {
                realm: 'school' as const,
                tenantId: b.tenant.id,
                host: schoolBSpec.primaryHost,
                role: 'school_admin',
                email: SHARED_ADMIN_EMAIL,
                password: passwordAdminB,
                totpSecret: mfaAdminB.secretBase32,
                loginUrl: schoolEntryUrl(schoolBSpec.primaryHost),
                created: adminB.created,
                schoolCreated: b.created,
              },
            }
          : {}),
        ...Object.fromEntries(
          EXTRA_SCHOOL_A_ROLES.map((spec) => {
            const extra = extraAccounts[spec.key]!;
            return [
              spec.key,
              {
                realm: 'school',
                tenantId: a.tenant.id,
                host: schoolASpec.primaryHost,
                role: spec.roleId,
                email: spec.email,
                password: extraPasswords[spec.key],
                totpSecret: extra.totpSecret,
                loginUrl: schoolEntryUrl(schoolASpec.primaryHost),
                created: extra.created,
              },
            ];
          }),
        ),
      },
    };

    writeFileSync(outFile, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(outFile, 0o600);
    } catch {
      /* Windows may ignore mode; ACL left to user profile dir */
    }
    writeFileSync(
      readmeFile,
      [
        'MySkolOS local acceptance credentials',
        '====================================',
        '',
        'Synthetic accounts only. Never commit this folder.',
        'Open credentials.json locally to copy email / password / totpSecret.',
        'ROLE-LOGIN.txt lists URLs, emails, and roles only (no secrets).',
        'TOTP: add totpSecret (base32) to an authenticator app; use the 6-digit code at login.',
        'Re-run: pnpm seed:local-acceptance  (rotates passwords+MFA; does not duplicate schools).',
        'Destructive wipe of tenant DBs is NOT performed by this seed.',
        '',
      ].join('\n'),
      { encoding: 'utf8', mode: 0o600 },
    );

    const cheatSheetFile = join(outDir, 'ROLE-LOGIN.txt');
    const schoolALogin = schoolEntryUrl(schoolASpec.primaryHost);
    const schoolBLogin = schoolEntryUrl(schoolBSpec.primaryHost);
    const platformLogin = platformEntryUrl;
    const cheatRows: Array<{ host: string; email: string; role: string }> = [
      { host: platformLogin, email: PLATFORM_EMAIL, role: 'platform_admin' },
      { host: schoolALogin, email: SHARED_ADMIN_EMAIL, role: 'school_admin' },
      { host: schoolALogin, email: TEACHER_EMAIL, role: 'teacher (form teacher on JSS 1A)' },
      { host: schoolALogin, email: PARENT_EMAIL, role: 'parent' },
      { host: schoolALogin, email: STUDENT_EMAIL, role: 'student' },
      ...EXTRA_SCHOOL_A_ROLES.map((spec) => ({
        host: schoolALogin,
        email: spec.email,
        role: spec.roleId,
      })),
      ...(seedSchoolB
        ? [{ host: schoolBLogin, email: SHARED_ADMIN_EMAIL, role: 'school_admin (School B only)' }]
        : []),
    ];
    writeFileSync(
      cheatSheetFile,
      [
        'MySkolOS Target A lab login cheat sheet (synthetic only)',
        '========================================================',
        '',
        'Passwords and TOTP secrets are NOT listed here.',
        'Open credentials.json in this same folder for secrets.',
        'Never copy this folder into git.',
        '',
        `School A:  ${schoolALogin}`,
        ...(seedSchoolB ? [`School B:  ${schoolBLogin}`] : []),
        `Platform:  ${platformLogin}`,
        '',
        'Email'.padEnd(42) + 'Role'.padEnd(36) + 'Login URL',
        '-'.repeat(120),
        ...cheatRows.map(
          (row) => `${row.email.padEnd(42)}${row.role.padEnd(36)}${row.host}`,
        ),
        '',
        'MFA is required. School Owner = school_admin. No public self-register.',
        'No production login-as-anyone switch.',
        '',
      ].join('\n'),
      { encoding: 'utf8' },
    );

    console.log(
      JSON.stringify({
        ok: true,
        credentialsFile: outFile,
        schools: {
          a: { host: schoolASpec.primaryHost, tenantId: a.tenant.id, created: a.created },
          ...(b
            ? { b: { host: schoolBSpec.primaryHost, tenantId: b.tenant.id, created: b.created } }
            : {}),
        },
        accountsProvisioned: [
          'platformAdmin',
          'schoolAAdmin',
          'schoolATeacher',
          'schoolAParent',
          'schoolAStudent',
          ...EXTRA_SCHOOL_A_ROLES.map((r) => r.key),
          ...(seedSchoolB ? (['schoolBAdmin'] as const) : []),
        ],
        cheatSheetFile,
        note: 'Passwords and TOTP secrets written only to credentialsFile — not printed here.',
      }),
    );
  } finally {
    await connections.closeAll();
    await controlPool.end();
  }
}

main().catch((err: unknown) => {
  console.error(
    'seed-local-acceptance FAILED:',
    err instanceof Error ? err.message : String(err),
  );
  process.exit(1);
});
