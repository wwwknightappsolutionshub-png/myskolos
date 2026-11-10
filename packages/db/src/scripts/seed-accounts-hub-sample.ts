/**
 * Seed term invoices, staff-recorded payments, and expenses so the bursary
 * Finance dashboard has real collection / trajectory / class figures.
 *
 * Loopback control DB only. Idempotent via HubSeed names and payment keys.
 *
 *   pnpm seed:accounts-hub
 *   pnpm seed:accounts-hub -- --slug=local-accept-a
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { applyMigrations } from '../migrate.js';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import type { TenantRecord } from '../registry.js';
import { createStudentDirect } from '../admissions.js';
import {
  createCatalogItem,
  createExpense,
  createExpenseCategory,
  createFeeCategory,
  generateFromCatalog,
  listFeeCategories,
} from '../ledger.js';
import { recordManualPayment } from '../fees.js';

const CAT_NAME = 'HubSeed Tuition';
const EXP_CAT = 'HubSeed Operations';
const ITEM_NAME = 'HubSeed term fees';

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

function argValue(flag: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`${flag}=`));
  return hit ? hit.slice(flag.length + 1) : undefined;
}

function asTenant(row: Record<string, unknown>): TenantRecord {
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

async function main(): Promise<void> {
  loadDotEnv();
  const controlUrl = process.env.CONTROL_DATABASE_URL;
  if (!controlUrl) throw new Error('CONTROL_DATABASE_URL required');
  const parsed = parsePgUrl(controlUrl);
  const loopback = new Set(['127.0.0.1', 'localhost', '::1']);
  if (!loopback.has(parsed.host.toLowerCase())) {
    throw new Error('REFUSED: CONTROL_DATABASE_URL must be loopback');
  }

  const slug = argValue('--slug') || process.env.SEED_TENANT_SLUG;
  const control = new pg.Pool({ connectionString: controlUrl });
  const tenantRow = slug
    ? (
        await control.query(
          `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
           FROM tenants WHERE slug = $1`,
          [slug],
        )
      ).rows[0]
    : (
        await control.query(
          `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
           FROM tenants
           WHERE lifecycle_state = 'ACTIVE'
           ORDER BY CASE WHEN slug = 'local-accept-a' THEN 0 ELSE 1 END, slug
           LIMIT 1`,
        )
      ).rows[0];
  if (!tenantRow) throw new Error('No ACTIVE tenant found. Pass --slug=...');
  const tenant = asTenant(tenantRow);
  if (tenant.lifecycleState !== 'ACTIVE') {
    throw new Error(`Tenant ${tenant.slug} is ${tenant.lifecycleState}`);
  }

  const connections = new TenantConnectionManager({
    poolCacheMax: 2,
    maxPerTenant: 1,
    idleTimeoutMs: 8000,
    connectionTimeoutMs: 8000,
    pgHost: parsed.host,
    pgPort: parsed.port,
  });

  const summary = await connections.withTenantClient(tenant, async (c) => {
    await applyMigrations(c, 'school');
    const admin = await c.query<{ id: string }>(
      `SELECT a.id
       FROM school_accounts a
       JOIN account_roles ar ON ar.account_id = a.id
       WHERE ar.role_id = 'school_admin' AND a.status = 'active'
       LIMIT 1`,
    );
    if (!admin.rows[0]) throw new Error('No active school_admin on this tenant');
    const accountId = admin.rows[0].id;

    let year = await c.query<{ id: string; name: string }>(
      `SELECT id, name FROM academic_years WHERE is_current = true LIMIT 1`,
    );
    if (!year.rows[0]) {
      year = await c.query(`SELECT id, name FROM academic_years ORDER BY starts_on DESC LIMIT 1`);
    }
    if (!year.rows[0]) throw new Error('Create an academic year first');
    const academicYearId = year.rows[0].id;

    let term = await c.query<{ id: string; name: string; ends_on: Date }>(
      `SELECT id, name, ends_on FROM academic_terms
       WHERE academic_year_id = $1
       ORDER BY CASE WHEN CURRENT_DATE BETWEEN starts_on AND ends_on THEN 0 ELSE 1 END, starts_on
       LIMIT 1`,
      [academicYearId],
    );
    if (!term.rows[0]) throw new Error('Create an academic term first');
    const academicTermId = term.rows[0].id;

    const classes = await c.query<{ id: string; name: string }>(
      `SELECT id, name FROM class_groups
       WHERE academic_year_id = $1 AND status = 'active'
       ORDER BY name ASC
       LIMIT 3`,
      [academicYearId],
    );
    if (!classes.rows[0]) throw new Error('Create a class first');

    for (const klass of classes.rows) {
      const enrolled = await c.query<{ c: number }>(
        `SELECT count(*)::int AS c FROM student_enrolments
         WHERE class_group_id = $1 AND academic_year_id = $2 AND status = 'enrolled'`,
        [klass.id, academicYearId],
      );
      if ((enrolled.rows[0]?.c ?? 0) > 0) continue;
      await createStudentDirect(c, accountId, {
        academicYearId,
        classGroupId: klass.id,
        givenName: 'Hub',
        familyName: `Seed${klass.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'Class'}`,
        dateOfBirth: '2014-03-12',
        gender: 'female',
        contactEmail: `hub.seed.${klass.id.slice(0, 8)}@local-accept.test`,
        addressLine: 'Hub seed address',
        guardian: {
          givenName: 'Parent',
          familyName: 'Seed',
          relationship: 'parent',
          email: `parent.seed.${klass.id.slice(0, 8)}@local-accept.test`,
        },
      });
    }

    const existingCats = await listFeeCategories(c, accountId);
    let categoryId = existingCats.find((x) => x.name === CAT_NAME)?.id;
    if (!categoryId) {
      const created = await createFeeCategory(c, accountId, { name: CAT_NAME });
      categoryId = created.id;
    }
    const items = await c.query(
      `SELECT id FROM fee_catalog_items WHERE category_id = $1 AND name = $2`,
      [categoryId, ITEM_NAME],
    );
    if (!items.rows[0]) {
      await createCatalogItem(c, accountId, {
        categoryId,
        name: ITEM_NAME,
        amountKobo: 15_000_000,
        academicYearId,
        academicTermId,
      });
    }

    const generated: string[] = [];
    for (const klass of classes.rows) {
      const result = await generateFromCatalog(c, accountId, {
        academicYearId,
        academicTermId,
        classGroupId: klass.id,
      });
      generated.push(
        `${klass.name}: ${(result.invoices ?? []).length} new / ${(result.outcomes ?? []).length} roster`,
      );
    }

    const issued = await c.query<{
      id: string;
      student_id: string;
      total_kobo: string;
      invoice_number: string;
    }>(
      `SELECT id, student_id, total_kobo::text, invoice_number
       FROM student_invoices
       WHERE academic_term_id = $1 AND status = 'issued'
       ORDER BY issued_at ASC`,
      [academicTermId],
    );
    let paid = 0;
    for (const [idx, inv] of issued.rows.entries()) {
      const total = Number(inv.total_kobo);
      const portion = idx % 3 === 0 ? total : idx % 3 === 1 ? Math.floor(total * 0.6) : 0;
      if (portion <= 0) continue;
      await recordManualPayment(c, accountId, {
        studentId: inv.student_id,
        amountKobo: portion,
        method: idx % 2 === 0 ? 'cash' : 'bank_transfer',
        paidOn: new Date().toISOString().slice(0, 10),
        idempotencyKey: `hub-seed-pay-${inv.id}`.slice(0, 80),
        allocations: [{ invoiceId: inv.id, amountKobo: portion }],
      });
      paid += 1;
    }

    const expCats = await c.query<{ id: string }>(
      `SELECT id FROM expense_categories WHERE name = $1`,
      [EXP_CAT],
    );
    const expCatId = expCats.rows[0]
      ? expCats.rows[0].id
      : (await createExpenseCategory(c, accountId, EXP_CAT)).id;
    const existingExp = await c.query(
      `SELECT id FROM expenses WHERE description = 'HubSeed diesel and supplies' LIMIT 1`,
    );
    if (!existingExp.rows[0]) {
      await createExpense(c, accountId, {
        categoryId: expCatId,
        amountKobo: 8_500_000,
        incurredOn: new Date().toISOString().slice(0, 10),
        description: 'HubSeed diesel and supplies',
      });
    }

    return {
      host: tenant.primaryHost,
      year: year.rows[0].name,
      term: term.rows[0].name,
      invoices: issued.rows.length,
      payments: paid,
      generated,
    };
  });

  await connections.closeAll();
  await control.end();
  console.log(
    `Accounts hub seed on ${tenant.slug} (${summary.host}) · ${summary.year} / ${summary.term}`,
  );
  for (const line of summary.generated) console.log(`  generate ${line}`);
  console.log(`  issued invoices ${summary.invoices}, staff-recorded payments ${summary.payments}`);
  console.log('Open Accounts & Ledger as school_admin / bursar / accounts to see the Finance dashboard.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
