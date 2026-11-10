/**
 * Seed 10 synthetic admission applications into Local Accept School A (Target A / OD-43).
 * Idempotent by application preferred marker in familyName suffix — skips if already present.
 *
 * Usage (repo root, CONTROL_DATABASE_URL loaded):
 *   pnpm --filter @myskolos/db exec tsx src/scripts/seed-admissions-intake-sample.ts
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import type { TenantRecord } from '../registry.js';
import {
  createApplication,
  decideApplication,
  type AdmissionDecision,
} from '../admissions.js';

const SEED_TAG = 'SeedIntake';

const APPLICANTS: Array<{
  givenName: string;
  familyName: string;
  preferredName?: string;
  dateOfBirth: string;
  guardianGiven: string;
  guardianFamily: string;
  relationship: string;
  email: string;
  /** Decision chain after create (received). Empty = leave as New. */
  decisions: AdmissionDecision[];
}> = [
  {
    givenName: 'Amara',
    familyName: `${SEED_TAG}Adebayo`,
    preferredName: 'Amy',
    dateOfBirth: '2015-03-12',
    guardianGiven: 'Tunde',
    guardianFamily: 'Adebayo',
    relationship: 'father',
    email: 'tunde.adebayo.seed@local-accept.test',
    decisions: [],
  },
  {
    givenName: 'Chinedu',
    familyName: `${SEED_TAG}Okafor`,
    dateOfBirth: '2014-07-21',
    guardianGiven: 'Ngozi',
    guardianFamily: 'Okafor',
    relationship: 'mother',
    email: 'ngozi.okafor.seed@local-accept.test',
    decisions: ['review'],
  },
  {
    givenName: 'Fatima',
    familyName: `${SEED_TAG}Bello`,
    dateOfBirth: '2015-11-02',
    guardianGiven: 'Ibrahim',
    guardianFamily: 'Bello',
    relationship: 'father',
    email: 'ibrahim.bello.seed@local-accept.test',
    decisions: ['review', 'offer'],
  },
  {
    givenName: 'Emeka',
    familyName: `${SEED_TAG}Nwosu`,
    dateOfBirth: '2013-01-18',
    guardianGiven: 'Ada',
    guardianFamily: 'Nwosu',
    relationship: 'mother',
    email: 'ada.nwosu.seed@local-accept.test',
    decisions: ['offer', 'accept'],
  },
  {
    givenName: 'Zainab',
    familyName: `${SEED_TAG}Yusuf`,
    dateOfBirth: '2016-05-09',
    guardianGiven: 'Halima',
    guardianFamily: 'Yusuf',
    relationship: 'mother',
    email: 'halima.yusuf.seed@local-accept.test',
    decisions: ['review'],
  },
  {
    givenName: 'Kelvin',
    familyName: `${SEED_TAG}Okoro`,
    dateOfBirth: '2014-09-30',
    guardianGiven: 'Chidi',
    guardianFamily: 'Okoro',
    relationship: 'father',
    email: 'chidi.okoro.seed@local-accept.test',
    decisions: ['offer'],
  },
  {
    givenName: 'Blessing',
    familyName: `${SEED_TAG}Eze`,
    dateOfBirth: '2015-12-25',
    guardianGiven: 'Uche',
    guardianFamily: 'Eze',
    relationship: 'parent',
    email: 'uche.eze.seed@local-accept.test',
    decisions: ['reject'],
  },
  {
    givenName: 'David',
    familyName: `${SEED_TAG}Johnson`,
    dateOfBirth: '2013-08-14',
    guardianGiven: 'Grace',
    guardianFamily: 'Johnson',
    relationship: 'guardian',
    email: 'grace.johnson.seed@local-accept.test',
    decisions: ['withdraw'],
  },
  {
    givenName: 'Halima',
    familyName: `${SEED_TAG}Musa`,
    dateOfBirth: '2016-02-03',
    guardianGiven: 'Sani',
    guardianFamily: 'Musa',
    relationship: 'father',
    email: 'sani.musa.seed@local-accept.test',
    decisions: ['review', 'offer', 'accept'],
  },
  {
    givenName: 'Ifeanyi',
    familyName: `${SEED_TAG}Umeh`,
    dateOfBirth: '2014-04-27',
    guardianGiven: 'Chioma',
    guardianFamily: 'Umeh',
    relationship: 'mother',
    email: 'chioma.umeh.seed@local-accept.test',
    decisions: [],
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

    const existing = await c.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM admission_applications
       WHERE family_name LIKE $1`,
      [`${SEED_TAG}%`],
    );
    if ((existing.rows[0]?.c ?? 0) >= 10) {
      return {
        skipped: true,
        year: year.rows[0].name,
        existing: existing.rows[0]!.c,
        created: [] as string[],
      };
    }

    const created: string[] = [];
    for (const a of APPLICANTS) {
      const dup = await c.query(
        `SELECT id FROM admission_applications
         WHERE lower(given_name) = lower($1) AND family_name = $2 LIMIT 1`,
        [a.givenName, a.familyName],
      );
      if (dup.rows[0]) continue;

      let app = await createApplication(c, accountId, {
        academicYearId,
        givenName: a.givenName,
        familyName: a.familyName,
        ...(a.preferredName ? { preferredName: a.preferredName } : {}),
        dateOfBirth: a.dateOfBirth,
        guardian: {
          givenName: a.guardianGiven,
          familyName: a.guardianFamily,
          relationship: a.relationship,
          email: a.email,
        },
      });
      for (const decision of a.decisions) {
        app = await decideApplication(c, accountId, app.id, decision, `Seed ${decision}`);
      }
      created.push(`${app.applicationNumber} ${app.givenName} ${app.familyName} → ${app.status}`);
    }
    return {
      skipped: false,
      year: year.rows[0].name,
      existing: existing.rows[0]?.c ?? 0,
      created,
    };
  });

  await connections.closeAll();
  await control.end();

  if (summary.skipped) {
    console.log(
      `Already have ${summary.existing} SeedIntake applications for ${summary.year}; nothing created.`,
    );
  } else {
    console.log(`Seeded ${summary.created.length} applications into ${tenant.slug} (${summary.year}):`);
    for (const line of summary.created) console.log(`  - ${line}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
