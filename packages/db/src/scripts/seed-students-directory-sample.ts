/**
 * Seed 3 synthetic students into Local Accept School A (Target A / OD-43).
 * Idempotent via familyName SeedStu* marker — skips rows already present.
 *
 * Usage (repo root, CONTROL_DATABASE_URL loaded):
 *   pnpm --filter @myskolos/db exec tsx src/scripts/seed-students-directory-sample.ts
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import type { TenantRecord } from '../registry.js';
import { createStudentDirect } from '../admissions.js';

const SEED_TAG = 'SeedStu';

const STUDENTS: Array<{
  givenName: string;
  familyName: string;
  dateOfBirth: string;
  gender: string;
  contactEmail: string;
  addressLine: string;
  guardianGiven: string;
  guardianFamily: string;
  relationship: string;
  guardianEmail: string;
}> = [
  {
    givenName: 'Ngozi',
    familyName: `${SEED_TAG}Okoye`,
    dateOfBirth: '2014-06-18',
    gender: 'female',
    contactEmail: 'ngozi.okoye.seed@local-accept.test',
    addressLine: '12 Admiralty Way, Lekki',
    guardianGiven: 'Ifeanyi',
    guardianFamily: 'Okoye',
    relationship: 'father',
    guardianEmail: 'ifeanyi.okoye.seed@local-accept.test',
  },
  {
    givenName: 'Tunde',
    familyName: `${SEED_TAG}Balogun`,
    dateOfBirth: '2013-11-02',
    gender: 'male',
    contactEmail: 'tunde.balogun.seed@local-accept.test',
    addressLine: '45 Ring Road, Ibadan',
    guardianGiven: 'Funke',
    guardianFamily: 'Balogun',
    relationship: 'mother',
    guardianEmail: 'funke.balogun.seed@local-accept.test',
  },
  {
    givenName: 'Aisha',
    familyName: `${SEED_TAG}Abdullahi`,
    dateOfBirth: '2015-02-27',
    gender: 'female',
    contactEmail: 'aisha.abdullahi.seed@local-accept.test',
    addressLine: '8 Ahmadu Bello Way, Abuja',
    guardianGiven: 'Musa',
    guardianFamily: 'Abdullahi',
    relationship: 'father',
    guardianEmail: 'musa.abdullahi.seed@local-accept.test',
  },
];

function loadDotEnv(): void {
  for (const file of [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i);
      if (!(k in process.env)) process.env[k] = t.slice(i + 1);
    }
  }
}

async function main() {
  loadDotEnv();
  const credPath = join(
    process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'),
    'MySkolOS',
    'local-acceptance',
    'credentials.json',
  );
  if (!existsSync(credPath)) {
    throw new Error(`Missing credentials at ${credPath}. Run pnpm seed:local-acceptance first.`);
  }
  const creds = JSON.parse(readFileSync(credPath, 'utf8')) as {
    accounts: { schoolAAdmin: { email: string; tenantId: string } };
  };
  const controlUrl = process.env.CONTROL_DATABASE_URL;
  if (!controlUrl) throw new Error('CONTROL_DATABASE_URL required');

  const control = new pg.Pool({ connectionString: controlUrl });
  const row = (
    await control.query(
      `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
       FROM tenants WHERE id = $1`,
      [creds.accounts.schoolAAdmin.tenantId],
    )
  ).rows[0];
  if (!row) throw new Error('School A tenant not found');

  const { host, port } = parsePgUrl(controlUrl);
  const connections = new TenantConnectionManager({
    poolCacheMax: 2,
    maxPerTenant: 1,
    idleTimeoutMs: 5000,
    connectionTimeoutMs: 5000,
    pgHost: host,
    pgPort: port,
  });
  const tenant: TenantRecord = {
    id: row.id,
    slug: row.slug,
    displayName: row.display_name,
    lifecycleState: row.lifecycle_state,
    primaryHost: row.primary_host,
    dbName: row.db_name,
    dbRole: row.db_role,
    secretRef: row.secret_ref,
    schemaVersion: row.schema_version,
  };

  const summary = await connections.withTenantClient(tenant, async (c) => {
    const email = creds.accounts.schoolAAdmin.email.trim().toLowerCase();
    const acc = await c.query<{ id: string }>(
      `SELECT id FROM school_accounts WHERE email_normalized = $1`,
      [email],
    );
    if (!acc.rows[0]) throw new Error('School A admin account missing');
    const accountId = acc.rows[0].id;

    let year = await c.query<{ id: string; name: string }>(
      `SELECT id, name FROM academic_years WHERE is_current = true LIMIT 1`,
    );
    if (!year.rows[0]) {
      year = await c.query<{ id: string; name: string }>(
        `SELECT id, name FROM academic_years ORDER BY starts_on DESC LIMIT 1`,
      );
    }
    if (!year.rows[0]) {
      throw new Error('No academic year in School A — create one in Academics first.');
    }
    const academicYearId = year.rows[0].id;

    let klass = await c.query<{ id: string; name: string }>(
      `SELECT id, name FROM class_groups
       WHERE academic_year_id = $1 AND status = 'active'
       ORDER BY name ASC LIMIT 1`,
      [academicYearId],
    );
    if (!klass.rows[0]) {
      klass = await c.query<{ id: string; name: string }>(
        `SELECT id, name FROM class_groups WHERE academic_year_id = $1 ORDER BY name ASC LIMIT 1`,
        [academicYearId],
      );
    }
    if (!klass.rows[0]) {
      throw new Error('No class in School A for the academic year — create one in Academics first.');
    }
    const classGroupId = klass.rows[0].id;

    const existing = await c.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM student_profiles WHERE family_name LIKE $1`,
      [`${SEED_TAG}%`],
    );
    if ((existing.rows[0]?.c ?? 0) >= 3) {
      return {
        skipped: true,
        year: year.rows[0].name,
        className: klass.rows[0].name,
        existing: existing.rows[0]!.c,
        created: [] as string[],
      };
    }

    const created: string[] = [];
    for (const s of STUDENTS) {
      const dup = await c.query(
        `SELECT id, admission_number FROM student_profiles
         WHERE lower(given_name) = lower($1) AND family_name = $2 LIMIT 1`,
        [s.givenName, s.familyName],
      );
      if (dup.rows[0]) {
        created.push(`${dup.rows[0].admission_number} ${s.givenName} ${s.familyName} (exists)`);
        continue;
      }

      const result = await createStudentDirect(c, accountId, {
        academicYearId,
        classGroupId,
        givenName: s.givenName,
        familyName: s.familyName,
        dateOfBirth: s.dateOfBirth,
        gender: s.gender,
        contactEmail: s.contactEmail,
        addressLine: s.addressLine,
        guardian: {
          givenName: s.guardianGiven,
          familyName: s.guardianFamily,
          relationship: s.relationship,
          email: s.guardianEmail,
        },
      });
      created.push(
        `${result.student.admissionNumber} ${result.student.givenName} ${result.student.familyName} → ${klass.rows[0]!.name}`,
      );
    }

    return {
      skipped: false,
      year: year.rows[0].name,
      className: klass.rows[0].name,
      existing: existing.rows[0]?.c ?? 0,
      created,
    };
  });

  await connections.closeAll();
  await control.end();

  if (summary.skipped) {
    console.log(
      `Already have ${summary.existing} SeedStu students for ${summary.year} / ${summary.className}; nothing created.`,
    );
  } else {
    console.log(
      `Seeded students into ${tenant.slug} (${summary.year} / ${summary.className}):`,
    );
    for (const line of summary.created) console.log(`  - ${line}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
