/**
 * Reversible Target A fixture: second active campus on local-accept-a only.
 *
 * Usage (repo root .env required):
 *   node --env-file=.env --import tsx packages/db/src/scripts/local-acceptance-second-campus-fixture.ts apply
 *   node --env-file=.env --import tsx packages/db/src/scripts/local-acceptance-second-campus-fixture.ts rollback
 *   node --env-file=.env --import tsx packages/db/src/scripts/local-acceptance-second-campus-fixture.ts status
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { TenantRegistry } from '../registry.js';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import { newId } from '../migrate.js';

const SCHOOL_A_SLUG = 'local-accept-a';
const FIXTURE_ACTIVE_CODE = 'ACCEPT-FIX-B';
const FIXTURE_INACTIVE_CODE = 'ACCEPT-FIX-INACT';

function statePath(): string {
  const base = process.env.LOCALAPPDATA ?? '';
  return join(base, 'MySkolOS', 'local-acceptance', 'campus-fixture-state.json');
}

function controlUrl(): string {
  const url = process.env.CONTROL_DATABASE_URL;
  if (!url) throw new Error('CONTROL_DATABASE_URL missing');
  return url;
}

type Snapshot = {
  activeCampusCount: number;
  campusCodes: string[];
  studentProfiles: number;
  studentEnrolments: number;
  studentInvoices: number;
  feePaymentsPosted: number;
};

async function tenantSnapshot(client: pg.PoolClient): Promise<Snapshot> {
    const camps = await client.query(`SELECT code, status FROM campuses ORDER BY lower(code)`);
    const students = await client.query(`SELECT count(*)::int AS c FROM student_profiles`);
    const enrol = await client.query(`SELECT count(*)::int AS c FROM student_enrolments`);
    const inv = await client.query(`SELECT count(*)::int AS c FROM student_invoices`);
    const pay = await client.query(`SELECT count(*)::int AS c FROM fee_payments WHERE status = 'posted'`);
  return {
    activeCampusCount: camps.rows.filter((r) => r.status === 'active').length,
    campusCodes: camps.rows.map((r) => String(r.code)),
    studentProfiles: Number(students.rows[0]?.c ?? 0),
    studentEnrolments: Number(enrol.rows[0]?.c ?? 0),
    studentInvoices: Number(inv.rows[0]?.c ?? 0),
    feePaymentsPosted: Number(pay.rows[0]?.c ?? 0),
  };
}

async function withSchoolA<T>(fn: (client: pg.PoolClient, tenantId: string, dbName: string) => Promise<T>) {
  const controlPool = new pg.Pool({ connectionString: controlUrl(), max: 2 });
  const registry = new TenantRegistry(controlPool);
  const record = await registry.findByHost('accept-a.lab.localhost');
  if (!record || record.slug !== SCHOOL_A_SLUG) throw new Error('local-accept-a tenant not found');
  const { host, port } = parsePgUrl(controlUrl());
  const connections = new TenantConnectionManager({
    poolCacheMax: 2,
    maxPerTenant: 1,
    idleTimeoutMs: 10_000,
    connectionTimeoutMs: 10_000,
    pgHost: host,
    pgPort: port,
  });
  try {
    return await connections.withTenantClient(record, (client) =>
      fn(client, record.id, record.dbName),
    );
  } finally {
    await controlPool.end();
  }
}

async function ensureAdminId(client: pg.PoolClient): Promise<string> {
  const row = await client.query(
    `SELECT account_id AS id
     FROM account_roles
     WHERE role_id = 'school_admin'
     LIMIT 1`,
  );
  if (row.rows[0]) return String(row.rows[0].id);
  const fallback = await client.query(
    `SELECT id FROM school_accounts WHERE status = 'active' ORDER BY created_at ASC LIMIT 1`,
  );
  if (!fallback.rows[0]) throw new Error('No active school account for created_by');
  return String(fallback.rows[0].id);
}

async function apply(): Promise<void> {
  const before = await withSchoolA(async (client, tenantId, dbName) => {
    const snap = await tenantSnapshot(client);
    const adminId = await ensureAdminId(client);
    let activeId: string | null = null;
    let inactiveId: string | null = null;

    const existing = await client.query(
      `SELECT id, code, status FROM campuses WHERE lower(code) IN ($1, $2)`,
      [FIXTURE_ACTIVE_CODE.toLowerCase(), FIXTURE_INACTIVE_CODE.toLowerCase()],
    );
    for (const row of existing.rows) {
      if (String(row.code).toUpperCase() === FIXTURE_ACTIVE_CODE) activeId = String(row.id);
      if (String(row.code).toUpperCase() === FIXTURE_INACTIVE_CODE) inactiveId = String(row.id);
    }

    if (!activeId) {
      activeId = newId();
      await client.query(
        `INSERT INTO campuses (id, code, name, status, is_default, created_by, country_code)
         VALUES ($1, $2, $3, 'active', false, $4, 'NG')`,
        [activeId, FIXTURE_ACTIVE_CODE, 'Local Accept Branch B', adminId],
      );
    }

    if (!inactiveId) {
      inactiveId = newId();
      await client.query(
        `INSERT INTO campuses (id, code, name, status, is_default, created_by, country_code)
         VALUES ($1, $2, $3, 'inactive', false, $4, 'NG')`,
        [inactiveId, FIXTURE_INACTIVE_CODE, 'Local Accept Branch (inactive fixture)', adminId],
      );
    }

    const after = await tenantSnapshot(client);
    return { snap, after, tenantId, dbName, adminId, activeId, inactiveId };
  });

  const state = {
    appliedAt: new Date().toISOString(),
    tenantSlug: SCHOOL_A_SLUG,
    tenantId: before.tenantId,
    dbName: before.dbName,
    before: before.snap,
    afterApply: before.after,
    fixture: {
      activeCampusId: before.activeId,
      inactiveCampusId: before.inactiveId,
      activeCode: FIXTURE_ACTIVE_CODE,
      inactiveCode: FIXTURE_INACTIVE_CODE,
    },
    rollback:
      'node --env-file=.env --import tsx packages/db/src/scripts/local-acceptance-second-campus-fixture.ts rollback',
  };
  mkdirSync(join(statePath(), '..'), { recursive: true });
  writeFileSync(statePath(), JSON.stringify(state, null, 2), 'utf8');
  console.log(JSON.stringify({ result: 'APPLIED', stateFile: statePath(), after: before.after }));
}

async function rollback(): Promise<void> {
  const file = statePath();
  if (!existsSync(file)) throw new Error(`No state file at ${file} — nothing to roll back`);
  const state = JSON.parse(readFileSync(file, 'utf8')) as {
    fixture: { activeCampusId: string; inactiveCampusId: string };
    before: Snapshot;
  };

  const result = await withSchoolA(async (client) => {
    const snapBefore = await tenantSnapshot(client);
    for (const id of [state.fixture.activeCampusId, state.fixture.inactiveCampusId]) {
      const refs = await client.query(
        `SELECT count(*)::int AS c FROM class_groups WHERE campus_id = $1`,
        [id],
      );
      if (Number(refs.rows[0]?.c ?? 0) > 0) {
        throw new Error(`Rollback refused: class_groups still reference campus ${id}`);
      }
      await client.query(`UPDATE school_accounts SET workspace_campus_id = NULL WHERE workspace_campus_id = $1`, [
        id,
      ]);
      await client.query(`DELETE FROM campuses WHERE id = $1 AND code IN ($2, $3)`, [
        id,
        FIXTURE_ACTIVE_CODE,
        FIXTURE_INACTIVE_CODE,
      ]);
    }
    const snapAfter = await tenantSnapshot(client);
    return { snapBefore, snapAfter };
  });

  const ok =
    result.snapAfter.studentProfiles === state.before.studentProfiles &&
    result.snapAfter.studentEnrolments === state.before.studentEnrolments &&
    result.snapAfter.studentInvoices === state.before.studentInvoices &&
    result.snapAfter.feePaymentsPosted === state.before.feePaymentsPosted;

  console.log(
    JSON.stringify({
      result: 'ROLLED_BACK',
      operationalCountsMatchBefore: ok,
      before: state.before,
      after: result.snapAfter,
    }),
  );
}

async function status(): Promise<void> {
  const file = statePath();
  const onDisk = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const live = await withSchoolA(async (client) => tenantSnapshot(client));
  console.log(JSON.stringify({ stateFile: existsSync(file) ? file : null, onDisk, live }));
}

const cmd = process.argv[2] ?? 'status';
if (cmd === 'apply') await apply();
else if (cmd === 'rollback') await rollback();
else if (cmd === 'status') await status();
else {
  console.error('Usage: apply | rollback | status');
  process.exit(2);
}