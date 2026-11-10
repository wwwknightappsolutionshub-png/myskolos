import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { asKobo } from './fees.js';
import { accountHasRole, getSchoolProfile } from './school-setup.js';
import { getPrivateObjectStore } from './file-storage.js';
import { getStaffProfile, staffProfileForAccount, type StaffEmploymentStatus } from './staff.js';
import { escapeCsvCell } from './file-validation.js';
import { computeMonthlyPayeKobo, DEFAULT_PAYE_POLICY, type PayePolicy } from './paye.js';
import { createInAppNotification } from './messaging.js';

/** Launch default currency. Not a legal or multi-currency policy. */
export const PAYROLL_CURRENCY = 'NGN';
export const PAYROLL_POLICY_ID = 'myskolos.payroll.configured.v1+paye.ng.pit.monthly.v1';
export const PAYROLL_POLICY_APPROVAL = 'owner_approved';
export const PAY_ITEM_KINDS = ['earning', 'deduction'] as const;
export type PayItemKind = (typeof PAY_ITEM_KINDS)[number];
export const PAYROLL_RUN_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'transferred',
] as const;
export type PayrollRunStatus = (typeof PAYROLL_RUN_STATUSES)[number];
export const PAYROLL_ENTRY_STATUSES = ['pending_approval', 'approved', 'declined'] as const;
export type PayrollEntryStatus = (typeof PAYROLL_ENTRY_STATUSES)[number];
export type PayrollActorKind = 'admin' | 'finance' | 'staff';

const PAYROLL_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PERIOD_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export interface PayPeriod {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
}

export interface StaffPayItem {
  id: string;
  staffId: string;
  kind: PayItemKind;
  code: string;
  description: string;
  amountKobo: number;
}

export interface PayrollLine {
  id: string;
  payrollRunId: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  kind: PayItemKind;
  code: string;
  description: string;
  amountKobo: number;
}

export interface PayrollRun {
  id: string;
  payPeriodId: string;
  periodName: string;
  startsOn: string;
  endsOn: string;
  runNumber: string;
  status: PayrollRunStatus;
  currency: string;
  calculationPolicyId: string;
  policyApproval: string;
  grossKobo: number;
  deductionKobo: number;
  netKobo: number;
  calculatedAt: string | null;
  submittedBy: string | null;
  approvedBy: string | null;
  transferredBy: string | null;
  transferredAt: string | null;
  transferReference: string | null;
  lines: PayrollLine[];
}

export interface PayrollAuditEvent {
  id: string;
  occurredAt: string;
  action: string;
  summary: string;
}

export interface PayrollEntry {
  id: string;
  payrollRunId: string;
  runNumber: string;
  runStatus: PayrollRunStatus;
  payPeriodId: string;
  periodName: string;
  startsOn: string;
  endsOn: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  status: PayrollEntryStatus;
  comments: string | null;
  grossKobo: number;
  deductionKobo: number;
  netKobo: number;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
}

export interface PayrollNotifyTarget {
  accountId: string;
  email: string;
  displayName: string;
  phoneE164: string | null;
}

export type PayrollDisputeStatus = 'open' | 'closed';

export interface PayrollDisputeMessage {
  id: string;
  authorAccountId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface PayrollDispute {
  id: string;
  ticketNumber: string;
  payrollEntryId: string;
  staffId: string;
  staffName: string;
  staffNumber: string;
  runNumber: string;
  periodName: string;
  raisedBy: string;
  lineCode: string | null;
  reason: string;
  status: PayrollDisputeStatus;
  createdAt: string;
  messages: PayrollDisputeMessage[];
}

export function monthPeriodBounds(periodMonth: string): {
  name: string;
  startsOn: string;
  endsOn: string;
} {
  if (!PERIOD_MONTH.test(periodMonth)) {
    throw new TenantAccessError('PAY_PERIOD_INVALID', 'period must be YYYY-MM');
  }
  const year = Number(periodMonth.slice(0, 4));
  const month = Number(periodMonth.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    name: `${MONTH_NAMES[month - 1]} ${year}`,
    startsOn: `${periodMonth}-01`,
    endsOn: `${periodMonth}-${String(last).padStart(2, '0')}`,
  };
}

function requirePayrollUuid(value: string, field: string): string {
  if (!PAYROLL_UUID.test(value)) {
    throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  }
  return value;
}

function isoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function isoTs(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export async function resolvePayrollActor(
  client: PoolClient,
  accountId: string,
): Promise<PayrollActorKind | null> {
  if (await accountHasRole(client, accountId, 'school_admin')) return 'admin';
  if (
    (await accountHasRole(client, accountId, 'bursar')) ||
    (await accountHasRole(client, accountId, 'accounts'))
  ) {
    return 'finance';
  }
  const directoryRoles = [
    'teacher',
    'health_officer',
    'librarian',
    'house_master',
    'storekeeper',
    'driver',
    'bus_coordinator',
  ] as const;
  for (const role of directoryRoles) {
    if (await accountHasRole(client, accountId, role)) return 'staff';
  }
  if (await staffProfileForAccount(client, accountId)) return 'staff';
  return null;
}

async function requirePayrollAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError(
      'PAYROLL_ADMIN_REQUIRED',
      'Staff compensation and payroll operations require school_admin',
    );
  }
}

export async function assertPayrollAdmin(client: PoolClient, accountId: string): Promise<void> {
  await requirePayrollAdmin(client, accountId);
}

async function requirePayrollOperator(
  client: PoolClient,
  accountId: string,
): Promise<Exclude<PayrollActorKind, 'staff'>> {
  const actor = await resolvePayrollActor(client, accountId);
  if (actor === 'admin' || actor === 'finance') return actor;
  throw new TenantAccessError(
    'PAYROLL_OPERATOR_REQUIRED',
    'Payroll setup requires school_admin, bursar, or accounts',
  );
}

async function audit(
  client: PoolClient,
  accountId: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), accountId, action, entityType, entityId, summary],
  );
}

export function isStaffPayrollEligible(input: {
  employmentStatus: StaffEmploymentStatus;
  startedOn: string | null;
  endedOn: string | null;
  periodStartsOn: string;
  periodEndsOn: string;
}): boolean {
  if (input.employmentStatus !== 'active') return false;
  if (input.startedOn && input.startedOn > input.periodEndsOn) return false;
  if (input.endedOn && input.endedOn < input.periodStartsOn) return false;
  return true;
}

export function reconcilePayrollTotals(lines: Array<{ kind: PayItemKind; amountKobo: number }>): {
  grossKobo: number;
  deductionKobo: number;
  netKobo: number;
} {
  let grossKobo = 0;
  let deductionKobo = 0;
  for (const line of lines) {
    const amount = asKobo(line.amountKobo, 'payroll line');
    if (line.kind === 'earning') grossKobo += amount;
    else deductionKobo += amount;
  }
  return { grossKobo, deductionKobo, netKobo: grossKobo - deductionKobo };
}

function mapPeriod(r: Record<string, unknown>): PayPeriod {
  return {
    id: String(r.id),
    name: String(r.name),
    startsOn: isoDate(r.starts_on),
    endsOn: isoDate(r.ends_on),
  };
}

function mapItem(r: Record<string, unknown>): StaffPayItem {
  return {
    id: String(r.id),
    staffId: String(r.staff_id),
    kind: r.kind as PayItemKind,
    code: String(r.code),
    description: String(r.description),
    amountKobo: Number(r.amount_kobo),
  };
}

function mapLine(r: Record<string, unknown>): PayrollLine {
  return {
    id: String(r.id),
    payrollRunId: String(r.payroll_run_id),
    staffId: String(r.staff_id),
    staffNumber: String(r.staff_number),
    staffName: `${String(r.given_name)} ${String(r.family_name)}`.trim(),
    kind: r.kind as PayItemKind,
    code: String(r.code),
    description: String(r.description),
    amountKobo: Number(r.amount_kobo),
  };
}

const RUN_SELECT = `SELECT r.id, r.pay_period_id, r.run_number, r.status, r.currency,
        r.calculation_policy_id, r.policy_approval, r.gross_kobo, r.deduction_kobo, r.net_kobo,
        r.calculated_at, r.submitted_by, r.approved_by, r.transferred_by, r.transferred_at,
        r.transfer_reference, p.name AS period_name, p.starts_on, p.ends_on
     FROM payroll_runs r
     JOIN pay_periods p ON p.id = r.pay_period_id`;

async function loadLines(client: PoolClient, runId: string): Promise<PayrollLine[]> {
  const result = await client.query(
    `SELECT l.id, l.payroll_run_id, l.staff_id, l.kind, l.code, l.description, l.amount_kobo,
            s.staff_number, s.given_name, s.family_name
     FROM payroll_lines l
     JOIN staff_profiles s ON s.id = l.staff_id
     WHERE l.payroll_run_id = $1
     ORDER BY s.family_name ASC, s.given_name ASC, l.kind ASC, l.code ASC`,
    [runId],
  );
  return result.rows.map((r) => mapLine(r as Record<string, unknown>));
}

function mapRun(r: Record<string, unknown>, lines: PayrollLine[]): PayrollRun {
  return {
    id: String(r.id),
    payPeriodId: String(r.pay_period_id),
    periodName: String(r.period_name),
    startsOn: isoDate(r.starts_on),
    endsOn: isoDate(r.ends_on),
    runNumber: String(r.run_number),
    status: r.status as PayrollRunStatus,
    currency: String(r.currency),
    calculationPolicyId: String(r.calculation_policy_id),
    policyApproval: String(r.policy_approval),
    grossKobo: Number(r.gross_kobo),
    deductionKobo: Number(r.deduction_kobo),
    netKobo: Number(r.net_kobo),
    calculatedAt: isoTs(r.calculated_at),
    submittedBy: r.submitted_by == null ? null : String(r.submitted_by),
    approvedBy: r.approved_by == null ? null : String(r.approved_by),
    transferredBy: r.transferred_by == null ? null : String(r.transferred_by),
    transferredAt: isoTs(r.transferred_at),
    transferReference: r.transfer_reference == null ? null : String(r.transfer_reference),
    lines,
  };
}

async function loadPayePolicy(client: PoolClient): Promise<PayePolicy> {
  const pol = await client.query(
    `SELECT code, relief_fixed_kobo, relief_percent, months_per_year
     FROM paye_policies WHERE active = TRUE ORDER BY code LIMIT 1`,
  );
  if (!pol.rows[0]) return DEFAULT_PAYE_POLICY;
  const bands = await client.query(
    `SELECT min_annual_kobo, max_annual_kobo, rate_bp
     FROM paye_policy_bands WHERE policy_id = (
       SELECT id FROM paye_policies WHERE code = $1
     ) ORDER BY seq ASC`,
    [pol.rows[0].code],
  );
  if (bands.rows.length === 0) return DEFAULT_PAYE_POLICY;
  return {
    code: String(pol.rows[0].code),
    reliefFixedKobo: Number(pol.rows[0].relief_fixed_kobo),
    reliefPercent: Number(pol.rows[0].relief_percent),
    monthsPerYear: Number(pol.rows[0].months_per_year),
    bands: bands.rows.map((b) => ({
      minAnnualKobo: Number(b.min_annual_kobo),
      maxAnnualKobo: b.max_annual_kobo == null ? null : Number(b.max_annual_kobo),
      rateBp: Number(b.rate_bp),
    })),
  };
}

async function getRunRow(
  client: PoolClient,
  runId: string,
): Promise<Record<string, unknown> | null> {
  const result = await client.query(`${RUN_SELECT} WHERE r.id = $1`, [runId]);
  return result.rows[0] ? (result.rows[0] as Record<string, unknown>) : null;
}

async function allocatePayrollNumber(client: PoolClient): Promise<string> {
  const yearKey = String(new Date().getUTCFullYear());
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ('payroll', $1, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences
     SET next_value = next_value + 1
     WHERE kind = 'payroll' AND year_key = $1
     RETURNING next_value - 1 AS n`,
    [yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate payroll number');
  return `PAY-${yearKey}-${String(n).padStart(4, '0')}`;
}

export async function listPayPeriods(client: PoolClient, accountId: string): Promise<PayPeriod[]> {
  await requirePayrollOperator(client, accountId);
  const result = await client.query(
    `SELECT id, name, starts_on, ends_on FROM pay_periods ORDER BY starts_on DESC`,
  );
  return result.rows.map((r) => mapPeriod(r as Record<string, unknown>));
}

export async function createPayPeriod(
  client: PoolClient,
  accountId: string,
  input: { name: string; startsOn: string; endsOn: string },
): Promise<PayPeriod> {
  await requirePayrollOperator(client, accountId);
  const name = input.name.trim();
  if (!name) throw new TenantAccessError('PAY_PERIOD_INVALID', 'name is required');
  if (input.endsOn < input.startsOn) {
    throw new TenantAccessError('PAY_PERIOD_INVALID', 'endsOn cannot be before startsOn');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO pay_periods (id, name, starts_on, ends_on, created_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, name, input.startsOn, input.endsOn, accountId],
    );
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      throw new TenantAccessError('PAY_PERIOD_CONFLICT', 'pay period already exists');
    }
    throw err;
  }
  await audit(
    client,
    accountId,
    'payroll.period.create',
    'pay_period',
    id,
    `created period ${name}`,
  );
  const created = await client.query(
    `SELECT id, name, starts_on, ends_on FROM pay_periods WHERE id = $1`,
    [id],
  );
  return mapPeriod(created.rows[0] as Record<string, unknown>);
}

export async function listStaffPayItems(
  client: PoolClient,
  accountId: string,
  staffId: string,
): Promise<StaffPayItem[]> {
  await requirePayrollAdmin(client, accountId);
  const staff = await getStaffProfile(client, staffId);
  if (!staff) throw new TenantAccessError('STAFF_NOT_FOUND', 'staff not found');
  const result = await client.query(
    `SELECT id, staff_id, kind, code, description, amount_kobo
     FROM staff_pay_items WHERE staff_id = $1
     ORDER BY kind ASC, code ASC`,
    [staffId],
  );
  return result.rows.map((r) => mapItem(r as Record<string, unknown>));
}

export async function replaceStaffPayItems(
  client: PoolClient,
  accountId: string,
  staffId: string,
  items: Array<{ kind: PayItemKind; code: string; description: string; amountKobo: number }>,
): Promise<StaffPayItem[]> {
  await requirePayrollAdmin(client, accountId);
  const staff = await getStaffProfile(client, staffId);
  if (!staff) throw new TenantAccessError('STAFF_NOT_FOUND', 'staff not found');
  const seen = new Set<string>();
  const normalized = items.map((item) => {
    if (!PAY_ITEM_KINDS.includes(item.kind)) {
      throw new TenantAccessError('PAY_ITEM_INVALID', 'kind must be earning or deduction');
    }
    const code = item.code.trim().toUpperCase();
    const description = item.description.trim();
    if (!code || !description) {
      throw new TenantAccessError('PAY_ITEM_INVALID', 'code and description are required');
    }
    const key = `${item.kind}:${code}`;
    if (seen.has(key)) throw new TenantAccessError('PAY_ITEM_CONFLICT', 'duplicate pay item code');
    seen.add(key);
    return {
      kind: item.kind,
      code,
      description,
      amountKobo: asKobo(item.amountKobo, 'pay item'),
    };
  });
  for (const item of normalized) {
    if (item.amountKobo <= 0) {
      throw new TenantAccessError('MONEY_INVALID', 'pay item amount must be greater than zero');
    }
  }
  await client.query('BEGIN');
  try {
    await client.query(`DELETE FROM staff_pay_items WHERE staff_id = $1`, [staffId]);
    for (const item of normalized) {
      await client.query(
        `INSERT INTO staff_pay_items (id, staff_id, kind, code, description, amount_kobo, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [newId(), staffId, item.kind, item.code, item.description, item.amountKobo, accountId],
      );
    }
    await audit(
      client,
      accountId,
      'payroll.compensation.replace',
      'staff_profile',
      staffId,
      `replaced ${normalized.length} configured pay items`,
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return listStaffPayItems(client, accountId, staffId);
}

export async function listPayrollRuns(
  client: PoolClient,
  accountId: string,
): Promise<PayrollRun[]> {
  await requirePayrollOperator(client, accountId);
  const result = await client.query(`${RUN_SELECT} ORDER BY p.starts_on DESC, r.created_at DESC`);
  const runs: PayrollRun[] = [];
  for (const row of result.rows) {
    const rec = row as Record<string, unknown>;
    runs.push(mapRun(rec, await loadLines(client, String(rec.id))));
  }
  return runs;
}

export async function getPayrollRun(
  client: PoolClient,
  accountId: string,
  runId: string,
): Promise<{ run: PayrollRun; auditEvents: PayrollAuditEvent[]; entries: PayrollEntry[] }> {
  await requirePayrollOperator(client, accountId);
  const row = await getRunRow(client, requirePayrollUuid(runId, 'runId'));
  if (!row) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
  const lines = await loadLines(client, runId);
  const auditRows = await client.query(
    `SELECT id, occurred_at, action, summary
     FROM school_audit_events
     WHERE entity_id = $1 AND entity_type IN ('payroll_run', 'pay_period')
     ORDER BY occurred_at DESC`,
    [runId],
  );
  return {
    run: mapRun(row, lines),
    auditEvents: auditRows.rows.map((r) => ({
      id: String(r.id),
      occurredAt: isoTs(r.occurred_at) ?? '',
      action: String(r.action),
      summary: String(r.summary),
    })),
    entries: await loadEntriesForRun(client, String(row.id)),
  };
}

export async function createDraftPayrollRun(
  client: PoolClient,
  accountId: string,
  payPeriodId: string,
): Promise<PayrollRun> {
  await requirePayrollOperator(client, accountId);
  requirePayrollUuid(payPeriodId, 'payPeriodId');
  const period = await client.query(
    `SELECT id, name, starts_on, ends_on FROM pay_periods WHERE id = $1`,
    [payPeriodId],
  );
  if (!period.rows[0]) throw new TenantAccessError('PAY_PERIOD_NOT_FOUND', 'pay period not found');
  const existing = await client.query(`${RUN_SELECT} WHERE r.pay_period_id = $1`, [payPeriodId]);
  if (existing.rows[0]) {
    const rec = existing.rows[0] as Record<string, unknown>;
    return mapRun(rec, await loadLines(client, String(rec.id)));
  }
  const id = newId();
  const runNumber = await allocatePayrollNumber(client);
  try {
    await client.query(
      `INSERT INTO payroll_runs (
         id, pay_period_id, run_number, status, currency, calculation_policy_id, policy_approval, created_by
       ) VALUES ($1,$2,$3,'draft',$4,$5,$6,$7)`,
      [
        id,
        payPeriodId,
        runNumber,
        PAYROLL_CURRENCY,
        PAYROLL_POLICY_ID,
        PAYROLL_POLICY_APPROVAL,
        accountId,
      ],
    );
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      const raced = await client.query(`${RUN_SELECT} WHERE r.pay_period_id = $1`, [payPeriodId]);
      if (raced.rows[0]) {
        const rec = raced.rows[0] as Record<string, unknown>;
        return mapRun(rec, await loadLines(client, String(rec.id)));
      }
      throw new TenantAccessError('PAYROLL_CONFLICT', 'payroll run already exists for this period');
    }
    throw err;
  }
  await audit(
    client,
    accountId,
    'payroll.run.create',
    'payroll_run',
    id,
    `created draft ${runNumber}`,
  );
  const row = await getRunRow(client, id);
  if (!row) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
  return mapRun(row, []);
}

export async function calculateDraftPayrollRun(
  client: PoolClient,
  accountId: string,
  runId: string,
): Promise<PayrollRun> {
  await requirePayrollOperator(client, accountId);
  await client.query('BEGIN');
  try {
    const existingEntries = await client.query(
      `SELECT 1 FROM payroll_entries WHERE payroll_run_id = $1 LIMIT 1`,
      [runId],
    );
    if (existingEntries.rows[0]) {
      throw new TenantAccessError(
        'PAYROLL_HAS_ENTRIES',
        'this run has staff entries and cannot be recalculated from compensation items',
      );
    }
    const locked = await client.query(
      `SELECT r.id, r.status, p.starts_on, p.ends_on
     FROM payroll_runs r
     JOIN pay_periods p ON p.id = r.pay_period_id
     WHERE r.id = $1
     FOR UPDATE OF r`,
      [runId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
    if (String(locked.rows[0].status) !== 'draft') {
      throw new TenantAccessError(
        'PAYROLL_NOT_DRAFT',
        'only draft payroll runs can be recalculated',
      );
    }
    const periodStartsOn = isoDate(locked.rows[0].starts_on);
    const periodEndsOn = isoDate(locked.rows[0].ends_on);
    await client.query(`DELETE FROM payroll_lines WHERE payroll_run_id = $1`, [runId]);
    const staffRows = await client.query(
      `SELECT s.id, s.employment_status, s.started_on, s.ended_on
     FROM staff_profiles s
     WHERE EXISTS (SELECT 1 FROM staff_pay_items i WHERE i.staff_id = s.id)`,
    );
    const lines: Array<{ kind: PayItemKind; amountKobo: number }> = [];
    const payePolicy = await loadPayePolicy(client);
    for (const staff of staffRows.rows) {
      const eligible = isStaffPayrollEligible({
        employmentStatus: String(staff.employment_status) as StaffEmploymentStatus,
        startedOn: staff.started_on ? isoDate(staff.started_on) : null,
        endedOn: staff.ended_on ? isoDate(staff.ended_on) : null,
        periodStartsOn,
        periodEndsOn,
      });
      if (!eligible) continue;
      const items = await client.query(
        `SELECT kind, code, description, amount_kobo FROM staff_pay_items WHERE staff_id = $1`,
        [staff.id],
      );
      let gross = 0;
      let otherDeductions = 0;
      for (const item of items.rows) {
        if (String(item.code).toUpperCase() === 'PAYE') continue;
        const amountKobo = asKobo(Number(item.amount_kobo), 'pay item');
        await client.query(
          `INSERT INTO payroll_lines (id, payroll_run_id, staff_id, kind, code, description, amount_kobo)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [newId(), runId, staff.id, item.kind, item.code, item.description, amountKobo],
        );
        lines.push({ kind: item.kind as PayItemKind, amountKobo });
        if (item.kind === 'earning') gross += amountKobo;
        else otherDeductions += amountKobo;
      }
      let paye = computeMonthlyPayeKobo(gross, payePolicy);
      const maxPaye = Math.max(0, gross - otherDeductions);
      if (paye > maxPaye) paye = maxPaye;
      if (paye > 0) {
        await client.query(
          `INSERT INTO payroll_lines (id, payroll_run_id, staff_id, kind, code, description, amount_kobo)
         VALUES ($1,$2,$3,'deduction','PAYE',$4,$5)`,
          [
            newId(),
            runId,
            staff.id,
            `Statutory PAYE (${payePolicy.code})`,
            paye,
          ],
        );
        lines.push({ kind: 'deduction', amountKobo: paye });
      }
    }
    const totals = reconcilePayrollTotals(lines);
    await client.query(
      `UPDATE payroll_runs
     SET gross_kobo = $2, deduction_kobo = $3, net_kobo = $4, calculated_at = now(), updated_at = now()
     WHERE id = $1`,
      [runId, totals.grossKobo, totals.deductionKobo, totals.netKobo],
    );
    await audit(
      client,
      accountId,
      'payroll.run.calculate',
      'payroll_run',
      runId,
      `calculated draft with statutory PAYE (${lines.length} lines)`,
    );
    const row = await getRunRow(client, runId);
    if (!row) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
    const calculated = mapRun(row, await loadLines(client, runId));
    await client.query('COMMIT');
    return calculated;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function patchPayrollLine(
  client: PoolClient,
  accountId: string,
  runId: string,
  lineId: string,
  amountKobo: number,
): Promise<PayrollRun> {
  await requirePayrollOperator(client, accountId);
  const amount = asKobo(amountKobo, 'payroll line');
  if (amount <= 0) {
    throw new TenantAccessError('MONEY_INVALID', 'payroll line amount must be greater than zero');
  }
  const locked = await client.query(
    `SELECT id, status FROM payroll_runs WHERE id = $1 FOR UPDATE`,
    [runId],
  );
  if (!locked.rows[0]) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
  if (String(locked.rows[0].status) !== 'draft') {
    throw new TenantAccessError('PAYROLL_NOT_DRAFT', 'only draft payroll lines can be edited');
  }
  const updated = await client.query(
    `UPDATE payroll_lines SET amount_kobo = $3 WHERE id = $1 AND payroll_run_id = $2 RETURNING id`,
    [lineId, runId, amount],
  );
  if (!updated.rows[0])
    throw new TenantAccessError('PAYROLL_LINE_NOT_FOUND', 'payroll line not found');
  const current = await loadLines(client, runId);
  const totals = reconcilePayrollTotals(current);
  await client.query(
    `UPDATE payroll_runs
     SET gross_kobo = $2, deduction_kobo = $3, net_kobo = $4, updated_at = now()
     WHERE id = $1`,
    [runId, totals.grossKobo, totals.deductionKobo, totals.netKobo],
  );
  await audit(
    client,
    accountId,
    'payroll.line.patch',
    'payroll_run',
    runId,
    'adjusted a draft payroll line amount',
  );
  const row = await getRunRow(client, runId);
  if (!row) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
  return mapRun(row, await loadLines(client, runId));
}

export async function submitOrApprovePayrollRun(
  client: PoolClient,
  accountId: string,
  runId: string,
): Promise<PayrollRun> {
  const actor = await requirePayrollOperator(client, accountId);
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT id, status, calculated_at, submitted_by FROM payroll_runs WHERE id = $1 FOR UPDATE`,
      [runId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
    const status = String(locked.rows[0].status);
    if (status === 'draft') {
      if (!locked.rows[0].calculated_at) {
        throw new TenantAccessError(
          'PAYROLL_NOT_CALCULATED',
          'calculate the draft before submitting for approval',
        );
      }
      await client.query(
        `UPDATE payroll_runs
         SET status = 'pending_approval', submitted_by = $2, submitted_at = now(), updated_at = now()
         WHERE id = $1`,
        [runId, accountId],
      );
      await audit(client, accountId, 'payroll.run.submit', 'payroll_run', runId, 'submitted for approval');
    } else if (status === 'pending_approval') {
      if (actor !== 'admin') {
        throw new TenantAccessError(
          'PAYROLL_ADMIN_REQUIRED',
          'only school_admin can approve a payroll run',
        );
      }
      const submittedBy = locked.rows[0].submitted_by
        ? String(locked.rows[0].submitted_by)
        : null;
      if (submittedBy && submittedBy === accountId) {
        throw new TenantAccessError(
          'PAYROLL_CHECKER_REQUIRED',
          'the staff member who submitted this run cannot approve it',
        );
      }
      await client.query(
        `UPDATE payroll_runs
         SET status = 'approved', approved_by = $2, approved_at = now(), updated_at = now()
         WHERE id = $1`,
        [runId, accountId],
      );
      await audit(client, accountId, 'payroll.run.approve', 'payroll_run', runId, 'approved');
    } else {
      throw new TenantAccessError(
        'PAYROLL_STATUS_INVALID',
        'this payroll run cannot be submitted or approved in its current status',
      );
    }
    const row = await getRunRow(client, runId);
    if (!row) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
    const run = mapRun(row, await loadLines(client, runId));
    await client.query('COMMIT');
    return run;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function transferPayrollRun(
  client: PoolClient,
  accountId: string,
  runId: string,
  transferReference: string,
  options?: { source?: 'offline' | 'paystack_webhook' },
): Promise<PayrollRun> {
  if (options?.source === 'paystack_webhook') {
    const actor = await client.query(`SELECT id FROM school_accounts WHERE id = $1`, [accountId]);
    if (!actor.rows[0]) {
      throw new TenantAccessError('PAYROLL_ACTOR_UNKNOWN', 'payroll checkout initiator is missing');
    }
  } else {
    await requirePayrollAdmin(client, accountId);
  }
  const ref = transferReference.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (ref.length < 3 || ref.length > 80) {
    throw new TenantAccessError('PAYROLL_TRANSFER_REF', 'transfer reference must be 3–80 characters');
  }
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT id, status FROM payroll_runs WHERE id = $1 FOR UPDATE`,
      [runId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
    if (String(locked.rows[0].status) !== 'approved') {
      throw new TenantAccessError(
        'PAYROLL_NOT_APPROVED',
        'only an approved payroll run can be marked transferred',
      );
    }
    const pending = await client.query(
      `SELECT 1 FROM payroll_entries WHERE payroll_run_id = $1 AND status = 'pending_approval' LIMIT 1`,
      [runId],
    );
    if (pending.rows[0]) {
      throw new TenantAccessError(
        'PAYROLL_ENTRY_PENDING',
        'approve or decline waiting staff entries before transfer',
      );
    }
    await client.query(
      `UPDATE payroll_runs
       SET status = 'transferred', transferred_by = $2, transferred_at = now(),
           transfer_reference = $3, updated_at = now()
       WHERE id = $1`,
      [runId, accountId, ref],
    );
    await audit(
      client,
      accountId,
      options?.source === 'paystack_webhook' ? 'payroll.run.transfer.paystack' : 'payroll.run.transfer',
      'payroll_run',
      runId,
      options?.source === 'paystack_webhook'
        ? 'marked transferred (Paystack webhook)'
        : 'marked transferred (offline bank confirmation)',
    );
    const row = await getRunRow(client, runId);
    if (!row) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
    const run = mapRun(row, await loadLines(client, runId));
    const { journalPayrollTransfer } = await import('./journals.js');
    await journalPayrollTransfer(client, accountId, {
      runId,
      runNumber: run.runNumber,
      occurredOn: new Date().toISOString().slice(0, 10),
      grossKobo: run.grossKobo,
      deductionKobo: run.deductionKobo,
      netKobo: run.netKobo,
    });
    await client.query('COMMIT');
    return run;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

/** Offline NUBAN-style payout file. Not a live Paystack transfer. */
export async function exportPayrollBankCsv(
  client: PoolClient,
  accountId: string,
  runId: string,
): Promise<{ csv: string; filename: string }> {
  await requirePayrollOperator(client, accountId);
  const run = await getPayrollRun(client, accountId, runId);
  const pending = await client.query(
    `SELECT 1 FROM payroll_entries WHERE payroll_run_id = $1 AND status = 'pending_approval' LIMIT 1`,
    [runId],
  );
  if (pending.rows[0]) {
    throw new TenantAccessError(
      'PAYROLL_ENTRY_PENDING',
      'approve or decline waiting staff entries before bank export',
    );
  }
  const entries = await client.query(
    `SELECT s.staff_number, s.given_name, s.family_name, s.bank_name, s.account_name, s.account_number,
            e.net_kobo
     FROM payroll_entries e
     JOIN staff_profiles s ON s.id = e.staff_id
     WHERE e.payroll_run_id = $1 AND e.status = 'approved'
     ORDER BY s.family_name, s.given_name`,
    [runId],
  );
  let rows = entries.rows;
  if (rows.length === 0) {
    const fromLines = await client.query(
      `SELECT s.staff_number, s.given_name, s.family_name, s.bank_name, s.account_name, s.account_number,
              SUM(CASE WHEN l.kind = 'earning' THEN l.amount_kobo ELSE -l.amount_kobo END)::bigint AS net_kobo
       FROM payroll_lines l
       JOIN staff_profiles s ON s.id = l.staff_id
       WHERE l.payroll_run_id = $1
       GROUP BY s.id, s.staff_number, s.given_name, s.family_name, s.bank_name, s.account_name, s.account_number
       ORDER BY s.family_name, s.given_name`,
      [runId],
    );
    rows = fromLines.rows;
  }
  if (rows.length === 0) {
    throw new TenantAccessError('PAYROLL_BANK_EXPORT_EMPTY', 'no approved staff rows to export');
  }
  const missing = rows.filter((r) => !/^[0-9]{10}$/.test(String(r.account_number ?? '')));
  if (missing.length) {
    throw new TenantAccessError(
      'BANK_DETAILS_REQUIRED',
      'every approved staff row needs a 10-digit account number before bank export',
    );
  }
  const header = [
    'staff_number',
    'staff_name',
    'bank_name',
    'account_name',
    'account_number',
    'net_kobo',
    'currency',
  ].join(',');
  const body = rows.map((r) =>
    [
      escapeCsvCell(String(r.staff_number)),
      escapeCsvCell(`${r.given_name} ${r.family_name}`.trim()),
      escapeCsvCell(String(r.bank_name ?? '')),
      escapeCsvCell(String(r.account_name ?? '')),
      escapeCsvCell(String(r.account_number ?? '')),
      escapeCsvCell(String(Number(r.net_kobo))),
      escapeCsvCell(PAYROLL_CURRENCY),
    ].join(','),
  );
  return {
    csv: `${header}\n${body.join('\n')}\n`,
    filename: `payroll-bank-${run.run.runNumber}.csv`,
  };
}

const ENTRY_SELECT = `SELECT e.id, e.payroll_run_id, e.staff_id, e.status, e.comments,
        e.gross_kobo, e.deduction_kobo, e.net_kobo, e.submitted_by, e.submitted_at, e.approved_by,
        r.run_number, r.status AS run_status, r.pay_period_id,
        p.name AS period_name, p.starts_on, p.ends_on,
        s.staff_number, s.given_name, s.family_name
     FROM payroll_entries e
     JOIN payroll_runs r ON r.id = e.payroll_run_id
     JOIN pay_periods p ON p.id = r.pay_period_id
     JOIN staff_profiles s ON s.id = e.staff_id`;

function mapEntry(r: Record<string, unknown>): PayrollEntry {
  return {
    id: String(r.id),
    payrollRunId: String(r.payroll_run_id),
    runNumber: String(r.run_number),
    runStatus: r.run_status as PayrollRunStatus,
    payPeriodId: String(r.pay_period_id),
    periodName: String(r.period_name),
    startsOn: isoDate(r.starts_on),
    endsOn: isoDate(r.ends_on),
    staffId: String(r.staff_id),
    staffNumber: String(r.staff_number),
    staffName: `${String(r.given_name)} ${String(r.family_name)}`.trim(),
    status: r.status as PayrollEntryStatus,
    comments: r.comments == null || String(r.comments).trim() === '' ? null : String(r.comments),
    grossKobo: Number(r.gross_kobo),
    deductionKobo: Number(r.deduction_kobo),
    netKobo: Number(r.net_kobo),
    submittedBy: r.submitted_by == null ? null : String(r.submitted_by),
    submittedAt: r.submitted_at ? new Date(String(r.submitted_at)).toISOString() : null,
    approvedBy: r.approved_by == null ? null : String(r.approved_by),
  };
}

async function loadEntriesForRun(client: PoolClient, runId: string): Promise<PayrollEntry[]> {
  const result = await client.query(
    `${ENTRY_SELECT} WHERE e.payroll_run_id = $1 ORDER BY s.family_name ASC, s.given_name ASC`,
    [runId],
  );
  return result.rows.map((row) => mapEntry(row as Record<string, unknown>));
}

async function loadEntry(client: PoolClient, entryId: string): Promise<PayrollEntry | null> {
  const result = await client.query(`${ENTRY_SELECT} WHERE e.id = $1`, [entryId]);
  return result.rows[0] ? mapEntry(result.rows[0] as Record<string, unknown>) : null;
}

async function listPayrollNotifyTargets(
  client: PoolClient,
  roleIds: string[],
  exceptAccountId: string,
): Promise<PayrollNotifyTarget[]> {
  const rows = await client.query(
    `SELECT DISTINCT a.id, a.email_normalized, a.display_name, a.phone_e164
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE a.status = 'active'
       AND r.role_id = ANY($1::text[])
       AND a.id <> $2`,
    [roleIds, exceptAccountId],
  );
  return rows.rows.map((r) => ({
    accountId: String(r.id),
    email: String(r.email_normalized),
    displayName: String(r.display_name),
    phoneE164: r.phone_e164 == null || String(r.phone_e164).trim() === '' ? null : String(r.phone_e164),
  }));
}

async function syncRunFromEntries(client: PoolClient, runId: string): Promise<void> {
  const locked = await client.query(
    `SELECT id, status FROM payroll_runs WHERE id = $1 FOR UPDATE`,
    [runId],
  );
  if (!locked.rows[0]) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll run not found');
  if (String(locked.rows[0].status) === 'transferred') return;
  const entries = await client.query(
    `SELECT status, gross_kobo, deduction_kobo FROM payroll_entries WHERE payroll_run_id = $1`,
    [runId],
  );
  let gross = 0;
  let deduction = 0;
  let pending = 0;
  let approved = 0;
  for (const row of entries.rows) {
    const status = String(row.status);
    if (status === 'declined') continue;
    gross += Number(row.gross_kobo);
    deduction += Number(row.deduction_kobo);
    if (status === 'pending_approval') pending += 1;
    if (status === 'approved') approved += 1;
  }
  const nextStatus =
    pending > 0 ? 'pending_approval' : approved > 0 ? 'approved' : 'draft';
  await client.query(
    `UPDATE payroll_runs
     SET status = $2, gross_kobo = $3, deduction_kobo = $4, net_kobo = $5,
         calculated_at = now(), updated_at = now()
     WHERE id = $1`,
    [runId, nextStatus, gross, deduction, gross - deduction],
  );
}

async function ensureMonthPayPeriod(
  client: PoolClient,
  accountId: string,
  periodMonth: string,
): Promise<PayPeriod> {
  const bounds = monthPeriodBounds(periodMonth);
  const existing = await client.query(
    `SELECT id, name, starts_on, ends_on FROM pay_periods
     WHERE starts_on = $1 AND ends_on = $2`,
    [bounds.startsOn, bounds.endsOn],
  );
  if (existing.rows[0]) return mapPeriod(existing.rows[0] as Record<string, unknown>);
  const byName = await client.query(
    `SELECT id, name, starts_on, ends_on FROM pay_periods WHERE lower(trim(name)) = lower(trim($1))`,
    [bounds.name],
  );
  if (byName.rows[0]) return mapPeriod(byName.rows[0] as Record<string, unknown>);
  return createPayPeriod(client, accountId, bounds);
}

export async function listPayrollStaffSuggest(
  client: PoolClient,
  accountId: string,
  query: string,
): Promise<Array<{ id: string; staffNumber: string; name: string; jobTitle: string | null }>> {
  await requirePayrollOperator(client, accountId);
  const q = query.trim().slice(0, 80);
  if (q.length < 1) return [];
  const like = `%${q.replace(/[%_\\]/g, '')}%`;
  const result = await client.query(
    `SELECT id, staff_number, given_name, family_name, job_title
     FROM staff_profiles
     WHERE employment_status = 'active'
       AND (
         staff_number ILIKE $1
         OR given_name ILIKE $1
         OR family_name ILIKE $1
         OR COALESCE(job_title, '') ILIKE $1
         OR COALESCE(department, '') ILIKE $1
       )
     ORDER BY family_name ASC, given_name ASC
     LIMIT 25`,
    [like],
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    staffNumber: String(r.staff_number),
    name: `${String(r.given_name)} ${String(r.family_name)}`.trim(),
    jobTitle: r.job_title ? String(r.job_title) : null,
  }));
}

export async function listPayrollEntries(
  client: PoolClient,
  accountId: string,
): Promise<PayrollEntry[]> {
  const actor = await resolvePayrollActor(client, accountId);
  if (!actor) {
    throw new TenantAccessError('PAYROLL_FORBIDDEN', 'payroll is not available for this account');
  }
  if (actor === 'staff') {
    const profile = await staffProfileForAccount(client, accountId);
    if (!profile) return [];
    const result = await client.query(
      `${ENTRY_SELECT} WHERE e.staff_id = $1
       ORDER BY p.starts_on DESC, s.family_name ASC, s.given_name ASC`,
      [profile.id],
    );
    return result.rows.map((row) => mapEntry(row as Record<string, unknown>));
  }
  const result = await client.query(
    `${ENTRY_SELECT} ORDER BY p.starts_on DESC, s.family_name ASC, s.given_name ASC`,
  );
  return result.rows.map((row) => mapEntry(row as Record<string, unknown>));
}

export async function createPayrollEntry(
  client: PoolClient,
  accountId: string,
  input: {
    periodMonth: string;
    staffId: string;
    grossKobo: number;
    deductions?: Array<{ amountKobo: number; description: string }>;
    comments?: string | null | undefined;
  },
): Promise<{ entry: PayrollEntry; notifyTargets: PayrollNotifyTarget[]; remindBody: string | null }> {
  const actor = await requirePayrollOperator(client, accountId);
  const staffId = requirePayrollUuid(input.staffId, 'staffId');
  const grossKobo = asKobo(input.grossKobo, 'gross salary');
  if (grossKobo <= 0) throw new TenantAccessError('MONEY_INVALID', 'gross salary must be greater than zero');
  const deductions = (input.deductions ?? []).map((item, i) => {
    const description = item.description.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160);
    if (!description) {
      throw new TenantAccessError('PAYROLL_DEDUCTION_REASON', `deduction ${i + 1} needs a description`);
    }
    const amountKobo = asKobo(item.amountKobo, `deduction ${i + 1}`);
    if (amountKobo <= 0) throw new TenantAccessError('MONEY_INVALID', 'deduction must be greater than zero');
    return { amountKobo, description };
  });
  if (deductions.length > 20) {
    throw new TenantAccessError('PAYROLL_DEDUCTIONS_LIMIT', 'at most 20 deduction fields');
  }
  const comments = (input.comments ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 500);
  const staff = await getStaffProfile(client, staffId);
  if (!staff) throw new TenantAccessError('STAFF_NOT_FOUND', 'staff not found');
  const period = await ensureMonthPayPeriod(client, accountId, input.periodMonth);
  if (
    !isStaffPayrollEligible({
      employmentStatus: staff.employmentStatus,
      startedOn: staff.startedOn,
      endedOn: staff.endedOn,
      periodStartsOn: period.startsOn,
      periodEndsOn: period.endsOn,
    })
  ) {
    throw new TenantAccessError('STAFF_NOT_ELIGIBLE', 'staff is not eligible in this period');
  }

  await client.query('BEGIN');
  try {
    const run = await createDraftPayrollRun(client, accountId, period.id);
    const locked = await client.query(
      `SELECT id, status FROM payroll_runs WHERE id = $1 FOR UPDATE`,
      [run.id],
    );
    if (String(locked.rows[0]?.status) === 'transferred') {
      throw new TenantAccessError('PAYROLL_PERIOD_CLOSED', 'this period has already been transferred');
    }
    const payePolicy = await loadPayePolicy(client);
    let userDeductions = 0;
    for (const item of deductions) userDeductions += item.amountKobo;
    let paye = computeMonthlyPayeKobo(grossKobo, payePolicy);
    const maxPaye = Math.max(0, grossKobo - userDeductions);
    if (paye > maxPaye) paye = maxPaye;
    const deductionKobo = userDeductions + paye;
    const netKobo = grossKobo - deductionKobo;
    if (netKobo < 0) throw new TenantAccessError('PAYROLL_NET_NEGATIVE', 'deductions exceed gross salary');

    const autoApprove = actor === 'admin';
    const entryId = newId();
    await client.query(
      `INSERT INTO payroll_entries (
         id, payroll_run_id, staff_id, status, comments, gross_kobo, deduction_kobo, net_kobo,
         submitted_by, submitted_at, approved_by, approved_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$10,$11)`,
      [
        entryId,
        run.id,
        staffId,
        autoApprove ? 'approved' : 'pending_approval',
        comments || null,
        grossKobo,
        deductionKobo,
        netKobo,
        accountId,
        autoApprove ? accountId : null,
        autoApprove ? new Date() : null,
      ],
    );
    await client.query(
      `INSERT INTO payroll_lines (id, payroll_run_id, staff_id, kind, code, description, amount_kobo)
       VALUES ($1,$2,$3,'earning','GROSS','Gross salary',$4)`,
      [newId(), run.id, staffId, grossKobo],
    );
    for (let i = 0; i < deductions.length; i += 1) {
      await client.query(
        `INSERT INTO payroll_lines (id, payroll_run_id, staff_id, kind, code, description, amount_kobo)
         VALUES ($1,$2,$3,'deduction',$4,$5,$6)`,
        [newId(), run.id, staffId, `DED${i + 1}`, deductions[i]!.description, deductions[i]!.amountKobo],
      );
    }
    if (paye > 0) {
      await client.query(
        `INSERT INTO payroll_lines (id, payroll_run_id, staff_id, kind, code, description, amount_kobo)
         VALUES ($1,$2,$3,'deduction','PAYE',$4,$5)`,
        [newId(), run.id, staffId, `Statutory PAYE (${payePolicy.code})`, paye],
      );
    }
    await syncRunFromEntries(client, run.id);
    await audit(
      client,
      accountId,
      autoApprove ? 'payroll.entry.create_approved' : 'payroll.entry.create',
      'payroll_run',
      run.id,
      `${autoApprove ? 'auto-approved' : 'submitted'} payroll for ${staff.staffNumber}`,
    );
    let notifyTargets: PayrollNotifyTarget[] = [];
    let remindBody: string | null = null;
    if (!autoApprove) {
      notifyTargets = await listPayrollNotifyTargets(client, ['school_admin'], accountId);
      remindBody = `Payroll ${run.runNumber} for ${staff.givenName} ${staff.familyName} is waiting for approval.`;
      for (const target of notifyTargets) {
        await createInAppNotification(client, {
          accountId: target.accountId,
          kind: 'system',
          title: 'Payroll waiting for approval',
          body: remindBody,
          href: '/app/payroll',
          sourceType: 'payroll_entry',
          sourceId: entryId,
        });
      }
    }
    await client.query('COMMIT');
    const entry = await loadEntry(client, entryId);
    if (!entry) throw new TenantAccessError('PAYROLL_NOT_FOUND', 'payroll entry not found');
    return { entry, notifyTargets, remindBody };
  } catch (err) {
    await client.query('ROLLBACK');
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      throw new TenantAccessError(
        'PAYROLL_ENTRY_CONFLICT',
        'this staff already has a payroll entry in this period',
      );
    }
    throw err;
  }
}

export async function approvePayrollEntry(
  client: PoolClient,
  accountId: string,
  entryIdRaw: string,
): Promise<PayrollEntry> {
  await requirePayrollAdmin(client, accountId);
  const entryId = requirePayrollUuid(entryIdRaw, 'entryId');
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT id, payroll_run_id, status, submitted_by FROM payroll_entries WHERE id = $1 FOR UPDATE`,
      [entryId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('PAYROLL_ENTRY_NOT_FOUND', 'payroll entry not found');
    if (String(locked.rows[0].status) === 'approved') {
      const existing = await loadEntry(client, entryId);
      await client.query('COMMIT');
      if (!existing) throw new TenantAccessError('PAYROLL_ENTRY_NOT_FOUND', 'payroll entry not found');
      return existing;
    }
    if (String(locked.rows[0].status) !== 'pending_approval') {
      throw new TenantAccessError('PAYROLL_ENTRY_STATUS', 'only waiting entries can be approved');
    }
    const submittedBy = locked.rows[0].submitted_by ? String(locked.rows[0].submitted_by) : null;
    if (submittedBy === accountId) {
      throw new TenantAccessError(
        'PAYROLL_CHECKER_REQUIRED',
        'the staff member who submitted this entry cannot approve it',
      );
    }
    const runLock = await client.query(
      `SELECT status FROM payroll_runs WHERE id = $1 FOR UPDATE`,
      [locked.rows[0].payroll_run_id],
    );
    if (String(runLock.rows[0]?.status) === 'transferred') {
      throw new TenantAccessError('PAYROLL_PERIOD_CLOSED', 'this period has already been transferred');
    }
    await client.query(
      `UPDATE payroll_entries
       SET status = 'approved', approved_by = $2, approved_at = now(), updated_at = now()
       WHERE id = $1`,
      [entryId, accountId],
    );
    await syncRunFromEntries(client, String(locked.rows[0].payroll_run_id));
    await audit(
      client,
      accountId,
      'payroll.entry.approve',
      'payroll_run',
      String(locked.rows[0].payroll_run_id),
      'approved staff payroll entry',
    );
    await client.query('COMMIT');
    const entry = await loadEntry(client, entryId);
    if (!entry) throw new TenantAccessError('PAYROLL_ENTRY_NOT_FOUND', 'payroll entry not found');
    return entry;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function declinePayrollEntry(
  client: PoolClient,
  accountId: string,
  entryIdRaw: string,
): Promise<PayrollEntry> {
  await requirePayrollAdmin(client, accountId);
  const entryId = requirePayrollUuid(entryIdRaw, 'entryId');
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT id, payroll_run_id, status, submitted_by FROM payroll_entries WHERE id = $1 FOR UPDATE`,
      [entryId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('PAYROLL_ENTRY_NOT_FOUND', 'payroll entry not found');
    if (String(locked.rows[0].status) !== 'pending_approval') {
      throw new TenantAccessError('PAYROLL_ENTRY_STATUS', 'only waiting entries can be declined');
    }
    const submittedBy = locked.rows[0].submitted_by ? String(locked.rows[0].submitted_by) : null;
    if (submittedBy === accountId) {
      throw new TenantAccessError(
        'PAYROLL_CHECKER_REQUIRED',
        'the staff member who submitted this entry cannot decline it',
      );
    }
    const runLock = await client.query(
      `SELECT status FROM payroll_runs WHERE id = $1 FOR UPDATE`,
      [locked.rows[0].payroll_run_id],
    );
    if (String(runLock.rows[0]?.status) === 'transferred') {
      throw new TenantAccessError('PAYROLL_PERIOD_CLOSED', 'this period has already been transferred');
    }
    await client.query(
      `UPDATE payroll_entries
       SET status = 'declined', declined_by = $2, declined_at = now(), updated_at = now()
       WHERE id = $1`,
      [entryId, accountId],
    );
    await syncRunFromEntries(client, String(locked.rows[0].payroll_run_id));
    await audit(
      client,
      accountId,
      'payroll.entry.decline',
      'payroll_run',
      String(locked.rows[0].payroll_run_id),
      'declined staff payroll entry',
    );
    await client.query('COMMIT');
    const entry = await loadEntry(client, entryId);
    if (!entry) throw new TenantAccessError('PAYROLL_ENTRY_NOT_FOUND', 'payroll entry not found');
    return entry;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

function payslipIssued(entry: PayrollEntry): boolean {
  return entry.status === 'approved' || entry.runStatus === 'transferred';
}

async function assertCanReadPayrollEntry(
  client: PoolClient,
  accountId: string,
  entry: PayrollEntry,
): Promise<void> {
  const actor = await resolvePayrollActor(client, accountId);
  if (!actor) {
    throw new TenantAccessError('PAYROLL_FORBIDDEN', 'payroll is not available for this account');
  }
  if (actor === 'staff') {
    const profile = await staffProfileForAccount(client, accountId);
    if (!profile || profile.id !== entry.staffId) {
      throw new TenantAccessError('PAYROLL_ENTRY_FORBIDDEN', 'this payslip is not for your staff record');
    }
  }
}

async function loadEntryLines(client: PoolClient, entry: PayrollEntry): Promise<PayrollLine[]> {
  const result = await client.query(
    `SELECT l.id, l.payroll_run_id, l.staff_id, l.kind, l.code, l.description, l.amount_kobo,
            s.staff_number, s.given_name, s.family_name
     FROM payroll_lines l
     JOIN staff_profiles s ON s.id = l.staff_id
     WHERE l.payroll_run_id = $1 AND l.staff_id = $2
     ORDER BY CASE l.kind WHEN 'earning' THEN 0 ELSE 1 END, l.code ASC`,
    [entry.payrollRunId, entry.staffId],
  );
  return result.rows.map((row) => mapLine(row as Record<string, unknown>));
}

export async function getPayrollPayslip(
  client: PoolClient,
  accountId: string,
  entryId: string,
): Promise<{ entry: PayrollEntry; lines: PayrollLine[]; disputes: PayrollDispute[] }> {
  const id = requirePayrollUuid(entryId, 'entryId');
  const entry = await loadEntry(client, id);
  if (!entry) throw new TenantAccessError('PAYROLL_ENTRY_NOT_FOUND', 'payroll entry not found');
  await assertCanReadPayrollEntry(client, accountId, entry);
  const lines = await loadEntryLines(client, entry);
  const disputes = await listDisputesForEntry(client, entry.id);
  return { entry, lines, disputes };
}

function koboLine(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}NGN ${Math.floor(abs / 100).toLocaleString('en-NG')}.${String(abs % 100).padStart(2, '0')}`;
}

function pdfEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function jpegDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 8 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1]!;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    }
    const len = bytes.readUInt16BE(i + 2);
    i += 2 + len;
  }
  return null;
}

export function payrollPayslipPdfBytes(input: {
  title: string;
  banner?: string;
  lines?: string[];
  schoolName?: string;
  schoolMotto?: string | null;
  staffName?: string;
  staffNumber?: string;
  periodName?: string;
  periodRange?: string;
  items?: Array<{ label: string; amount: string; emphasis?: boolean }>;
  notes?: string | null;
  platformName?: string;
  platformSite?: string;
  logoJpeg?: Buffer | null;
}): Buffer {
  const school = (input.schoolName ?? 'School').slice(0, 80);
  const platform = (input.platformName ?? 'MySkolOS').slice(0, 40);
  const site = (input.platformSite ?? 'https://myskolos.com').slice(0, 80);
  const logo = input.logoJpeg && jpegDimensions(input.logoJpeg) ? input.logoJpeg : null;
  const logoSize = logo ? jpegDimensions(logo) : null;
  const pageW = 595;
  const pageH = 842;
  const ops: string[] = [];
  ops.push('q 0.000 0.125 0.247 rg 0 762 595 80 re f Q');
  ops.push('q 0.000 0.494 0.655 rg 0 754 595 8 re f Q');
  ops.push('q 0.000 0.306 0.537 rg 0 36 595 28 re f Q');
  const textX = logoSize ? 118 : 36;
  ops.push('BT');
  ops.push(
    `/F2 9 Tf 1 1 1 rg ${textX} 818 Td (${pdfEscape((input.banner ?? 'CONFIDENTIAL STAFF PAYSLIP').slice(0, 42))}) Tj`,
  );
  ops.push(`/F2 18 Tf 1 1 1 rg ${textX} 792 Td (${pdfEscape(school)}) Tj`);
  if (input.schoolMotto) {
    ops.push(`/F1 9 Tf 0.78 0.90 0.96 rg ${textX} 776 Td (${pdfEscape(input.schoolMotto.slice(0, 90))}) Tj`);
  }
  ops.push(`/F1 10 Tf 1 1 1 rg ${pageW - 200} 800 Td (${pdfEscape(input.title.slice(0, 42))}) Tj`);
  ops.push('ET');
  ops.push('q 0.000 0.125 0.247 rg 36 700 523 40 re f Q');
  ops.push('BT');
  ops.push(
    `/F1 9 Tf 1 1 1 rg 48 724 Td (${pdfEscape(`Staff  ${(input.staffName ?? '').slice(0, 48)}`)}) Tj`,
  );
  ops.push(
    `/F1 9 Tf 1 1 1 rg 320 724 Td (${pdfEscape(`ID  ${(input.staffNumber ?? '—').slice(0, 24)}`)}) Tj`,
  );
  ops.push(
    `/F1 9 Tf 1 1 1 rg 48 708 Td (${pdfEscape(`Period  ${(input.periodName ?? '').slice(0, 40)}`)}) Tj`,
  );
  ops.push(
    `/F1 9 Tf 1 1 1 rg 320 708 Td (${pdfEscape((input.periodRange ?? '').slice(0, 40))}) Tj`,
  );
  ops.push('ET');
  const colItem = 48;
  const colAmt = 420;
  ops.push('q 0.94 0.96 0.98 rg 36 644 523 22 re f Q');
  ops.push(
    `BT /F2 9 Tf 0.000 0.125 0.247 rg 1 0 0 1 ${colItem} 651 Tm (ITEM) Tj 1 0 0 1 ${colAmt} 651 Tm (AMOUNT) Tj ET`,
  );
  const items: Array<{ label: string; amount: string; emphasis?: boolean }> =
    input.items ?? (input.lines ?? []).map((line) => ({ label: line, amount: '' }));
  let y = 622;
  for (const item of items.slice(0, 22)) {
    if (item.emphasis) ops.push(`q 0.000 0.125 0.247 rg 36 ${y - 6} 523 20 re f Q`);
    const color = item.emphasis ? '1 1 1' : '0.000 0.125 0.247';
    const font = item.emphasis ? '/F2' : '/F1';
    const label = pdfEscape(item.label.slice(0, 62));
    const amount = pdfEscape(item.amount.slice(0, 22));
    ops.push(`BT ${font} 9 Tf ${color} rg 1 0 0 1 ${colItem} ${y} Tm (${label}) Tj ET`);
    ops.push(`BT ${font} 9 Tf ${color} rg 1 0 0 1 ${colAmt} ${y} Tm (${amount}) Tj ET`);
    y -= 22;
  }
  if (input.notes) {
    y -= 16;
    ops.push(
      `BT /F1 8 Tf 0.25 0.35 0.45 rg 1 0 0 1 36 ${y} Tm (${pdfEscape(`Notes: ${input.notes}`.slice(0, 110))}) Tj ET`,
    );
  }
  y -= 22;
  ops.push(
    `BT /F1 8 Tf 0.35 0.45 0.55 rg 1 0 0 1 36 ${Math.max(72, y)} Tm (${pdfEscape('School-local payslip. Not a bank transfer confirmation.')}) Tj ET`,
  );
  ops.push(
    `BT /F2 9 Tf 1 1 1 rg 36 48 Td (${pdfEscape(`Powered by: ${platform}`)}) Tj 0 -12 Td /F1 8 Tf (${pdfEscape(site)}) Tj ET`,
  );
  const streamParts = [...ops];
  if (logo && logoSize) {
    const maxH = 48;
    const scale = Math.min(48 / logoSize.width, maxH / logoSize.height);
    const w = Math.round(logoSize.width * scale);
    const h = Math.round(logoSize.height * scale);
    streamParts.unshift(`q ${w} 0 0 ${h} 36 ${792 - h} cm /Im1 Do Q`);
  }
  const stream = streamParts.join('\n');
  const xobjects = logo
    ? `/XObject << /Im1 7 0 R >>`
    : '';
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> ${xobjects} >> >> endobj`,
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
  ];
  if (logo) {
    objects.push(
      `7 0 obj << /Type /XObject /Subtype /Image /Width ${logoSize!.width} /Height ${logoSize!.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.length} >> stream\n`,
    );
  }
  let offset = 9;
  const xref = ['0000000000 65535 f '];
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  for (let i = 0; i < objects.length; i += 1) {
    xref.push(`${String(offset).padStart(10, '0')} 00000 n `);
    const obj = objects[i]!;
    if (logo && i === objects.length - 1 && obj.includes('/Im1') === false && obj.includes('/DCTDecode')) {
      const head = Buffer.from(obj);
      const tail = Buffer.from('\nendstream endobj\n');
      chunks.push(head, logo, tail);
      offset += head.length + logo.length + tail.length;
    } else {
      const buf = Buffer.from(`${obj}\n`);
      chunks.push(buf);
      offset += buf.length;
    }
  }
  const xrefStart = offset;
  const xrefBlock = Buffer.from(`xref\n0 ${objects.length + 1}\n${xref.join('\n')}\n`);
  const trailer = Buffer.from(
    `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );
  return Buffer.concat([...chunks, xrefBlock, trailer]);
}

async function loadSchoolLogoJpeg(client: PoolClient): Promise<Buffer | null> {
  const profile = await getSchoolProfile(client);
  if (!profile?.logoDocumentId) return null;
  const row = await client.query(
    `SELECT storage_key, detected_mime FROM school_documents
     WHERE id = $1 AND lifecycle = 'accepted' AND scan_status = 'clean'`,
    [profile.logoDocumentId],
  );
  if (!row.rows[0]) return null;
  const mime = String(row.rows[0].detected_mime ?? '');
  if (!mime.includes('jpeg') && mime !== 'image/jpg') return null;
  try {
    const obj = await getPrivateObjectStore().getObject(String(row.rows[0].storage_key));
    return jpegDimensions(obj.bytes) ? obj.bytes : null;
  } catch {
    return null;
  }
}

export async function downloadPayrollPayslipPdf(
  client: PoolClient,
  accountId: string,
  entryId: string,
): Promise<{ bytes: Buffer; contentType: 'application/pdf'; filename: string }> {
  const { entry, lines } = await getPayrollPayslip(client, accountId, entryId);
  if (!payslipIssued(entry)) {
    throw new TenantAccessError(
      'PAYSLIP_NOT_ISSUED',
      'This payslip is not ready to download until bursar or school owner posts it.',
    );
  }
  const profile = await getSchoolProfile(client);
  const logoJpeg = await loadSchoolLogoJpeg(client);
  const items = [
    ...lines.map((line) => ({
      label: `${line.description} (${line.kind})`,
      amount: koboLine(line.amountKobo),
    })),
    { label: 'Net pay', amount: koboLine(entry.netKobo), emphasis: true },
  ];
  const bytes = payrollPayslipPdfBytes({
    title: `Payslip ${entry.runNumber}`,
    schoolName: profile?.displayName ?? 'School',
    schoolMotto: profile?.motto ?? null,
    staffName: entry.staffName,
    staffNumber: entry.staffNumber,
    periodName: entry.periodName,
    periodRange: `${entry.startsOn} – ${entry.endsOn}`,
    items,
    notes: entry.comments,
    platformName: 'MySkolOS',
    platformSite: 'https://myskolos.com',
    logoJpeg,
  });
  return {
    bytes,
    contentType: 'application/pdf',
    filename: `payslip-${entry.runNumber.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`,
  };
}

function mapDispute(row: Record<string, unknown>): PayrollDispute {
  return {
    id: String(row.id),
    ticketNumber: String(row.ticket_number),
    payrollEntryId: String(row.payroll_entry_id),
    staffId: String(row.staff_id),
    staffName: `${String(row.given_name ?? '')} ${String(row.family_name ?? '')}`.trim(),
    staffNumber: String(row.staff_number ?? ''),
    runNumber: String(row.run_number ?? ''),
    periodName: String(row.period_name ?? ''),
    raisedBy: String(row.raised_by),
    lineCode: row.line_code == null ? null : String(row.line_code),
    reason: String(row.reason),
    status: String(row.status) as PayrollDisputeStatus,
    createdAt: new Date(String(row.created_at)).toISOString(),
    messages: [],
  };
}

function mapDisputeMessage(row: Record<string, unknown>): PayrollDisputeMessage {
  return {
    id: String(row.id),
    authorAccountId: String(row.author_account_id),
    authorName: String(row.display_name ?? 'School account'),
    body: String(row.body),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

async function attachDisputeMessages(
  client: PoolClient,
  disputes: PayrollDispute[],
): Promise<PayrollDispute[]> {
  if (disputes.length === 0) return disputes;
  const result = await client.query(
    `SELECT m.id, m.dispute_id, m.author_account_id, m.body, m.created_at, a.display_name
     FROM payroll_dispute_messages m
     JOIN school_accounts a ON a.id = m.author_account_id
     WHERE m.dispute_id = ANY($1::uuid[])
     ORDER BY m.created_at ASC`,
    [disputes.map((d) => d.id)],
  );
  const byDispute = new Map<string, PayrollDisputeMessage[]>();
  for (const row of result.rows) {
    const disputeId = String(row.dispute_id);
    const list = byDispute.get(disputeId) ?? [];
    list.push(mapDisputeMessage(row as Record<string, unknown>));
    byDispute.set(disputeId, list);
  }
  return disputes.map((d) => ({ ...d, messages: byDispute.get(d.id) ?? [] }));
}

const DISPUTE_SELECT = `SELECT d.*, s.given_name, s.family_name, s.staff_number,
        r.run_number, p.name AS period_name
     FROM payroll_disputes d
     JOIN staff_profiles s ON s.id = d.staff_id
     JOIN payroll_entries e ON e.id = d.payroll_entry_id
     JOIN payroll_runs r ON r.id = e.payroll_run_id
     JOIN pay_periods p ON p.id = r.pay_period_id`;

async function listDisputesForEntry(client: PoolClient, entryId: string): Promise<PayrollDispute[]> {
  const result = await client.query(
    `${DISPUTE_SELECT} WHERE d.payroll_entry_id = $1 ORDER BY d.created_at DESC`,
    [entryId],
  );
  return attachDisputeMessages(
    client,
    result.rows.map((row) => mapDispute(row as Record<string, unknown>)),
  );
}

async function allocateDisputeNumber(client: PoolClient): Promise<string> {
  const yearKey = String(new Date().getUTCFullYear());
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ('payroll_dispute', $1, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences
     SET next_value = next_value + 1
     WHERE kind = 'payroll_dispute' AND year_key = $1
     RETURNING next_value - 1 AS n`,
    [yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate dispute ticket');
  return `DSP-${yearKey}-${String(n).padStart(4, '0')}`;
}

export async function listPayrollDisputes(
  client: PoolClient,
  accountId: string,
): Promise<PayrollDispute[]> {
  const actor = await resolvePayrollActor(client, accountId);
  if (!actor) {
    throw new TenantAccessError('PAYROLL_FORBIDDEN', 'payroll is not available for this account');
  }
  if (actor === 'admin' || actor === 'finance') {
    const result = await client.query(
      `${DISPUTE_SELECT} WHERE d.status = 'open' ORDER BY d.created_at DESC`,
    );
    return attachDisputeMessages(
      client,
      result.rows.map((row) => mapDispute(row as Record<string, unknown>)),
    );
  }
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff) return [];
  const result = await client.query(
    `${DISPUTE_SELECT} WHERE d.staff_id = $1 ORDER BY d.created_at DESC`,
    [staff.id],
  );
  return attachDisputeMessages(
    client,
    result.rows.map((row) => mapDispute(row as Record<string, unknown>)),
  );
}

export async function createPayrollDispute(
  client: PoolClient,
  accountId: string,
  entryIdRaw: string,
  input: { reason: string; lineCode?: string | undefined },
): Promise<{
  dispute: PayrollDispute;
  notifyTargets: PayrollNotifyTarget[];
  remindBody: string;
}> {
  const entryId = requirePayrollUuid(entryIdRaw, 'entryId');
  const reason = input.reason.trim();
  if (reason.length < 10 || reason.length > 800) {
    throw new TenantAccessError('PAYSLIP_DISPUTE_INVALID', 'Explain the deduction in 10–800 characters');
  }
  const lineCode = input.lineCode?.trim() ? input.lineCode.trim().slice(0, 40) : null;
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff) {
    throw new TenantAccessError('PAYROLL_STAFF_REQUIRED', 'Only the named staff member can dispute this payslip');
  }
  const entry = await loadEntry(client, entryId);
  if (!entry) throw new TenantAccessError('PAYROLL_ENTRY_NOT_FOUND', 'payroll entry not found');
  if (entry.staffId !== staff.id) {
    throw new TenantAccessError('PAYROLL_FORBIDDEN', 'You can only dispute your own payslip');
  }
  if (!payslipIssued(entry)) {
    throw new TenantAccessError('PAYSLIP_NOT_ISSUED', 'Wait until the payslip is posted before disputing a deduction');
  }
  if (entry.deductionKobo <= 0) {
    throw new TenantAccessError('PAYSLIP_NO_DEDUCTION', 'This payslip has no deductions to dispute');
  }
  await client.query('BEGIN');
  try {
    const existing = await client.query(
      `SELECT id FROM payroll_disputes WHERE payroll_entry_id = $1 AND status = 'open' FOR UPDATE`,
      [entryId],
    );
    if (existing.rows[0]) {
      throw new TenantAccessError(
        'PAYSLIP_DISPUTE_OPEN',
        'An open deduction dispute already exists for this payslip',
      );
    }
    const id = newId();
    const ticketNumber = await allocateDisputeNumber(client);
    await client.query(
      `INSERT INTO payroll_disputes (
         id, ticket_number, payroll_entry_id, staff_id, raised_by, line_code, reason, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'open')`,
      [id, ticketNumber, entryId, staff.id, accountId, lineCode, reason],
    );
    await audit(
      client,
      accountId,
      'payroll.dispute.create',
      'payroll_entry',
      entryId,
      `opened deduction dispute ${ticketNumber}`,
    );
    const notifyTargets = await listPayrollNotifyTargets(
      client,
      ['school_admin', 'bursar', 'accounts'],
      accountId,
    );
    const raiser = await client.query(
      `SELECT id, email_normalized, display_name, phone_e164 FROM school_accounts WHERE id = $1`,
      [accountId],
    );
    if (raiser.rows[0]) {
      notifyTargets.push({
        accountId: String(raiser.rows[0].id),
        email: String(raiser.rows[0].email_normalized),
        displayName: String(raiser.rows[0].display_name),
        phoneE164:
          raiser.rows[0].phone_e164 == null || String(raiser.rows[0].phone_e164).trim() === ''
            ? null
            : String(raiser.rows[0].phone_e164),
      });
    }
    const remindBody = `${staff.givenName} ${staff.familyName} opened deduction dispute ${ticketNumber} on ${entry.runNumber}.`;
    const unique = new Map<string, PayrollNotifyTarget>();
    for (const target of notifyTargets) unique.set(target.accountId, target);
    for (const target of unique.values()) {
      await createInAppNotification(client, {
        accountId: target.accountId,
        kind: 'system',
        title: target.accountId === accountId ? 'Deduction dispute submitted' : 'Open payslip deduction dispute',
        body: remindBody,
        href: '/app/payroll',
        sourceType: 'payroll_dispute',
        sourceId: id,
      });
    }
    await client.query('COMMIT');
    const loaded = await client.query(`${DISPUTE_SELECT} WHERE d.id = $1`, [id]);
    const [dispute] = await attachDisputeMessages(client, [
      mapDispute(loaded.rows[0] as Record<string, unknown>),
    ]);
    if (!dispute) throw new TenantAccessError('PAYSLIP_DISPUTE_NOT_FOUND', 'dispute ticket was not found');
    return {
      dispute,
      notifyTargets: [...unique.values()],
      remindBody,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function replyPayrollDispute(
  client: PoolClient,
  accountId: string,
  disputeIdRaw: string,
  bodyRaw: string,
): Promise<{
  dispute: PayrollDispute;
  notifyTargets: PayrollNotifyTarget[];
  remindBody: string;
}> {
  const disputeId = requirePayrollUuid(disputeIdRaw, 'disputeId');
  const body = bodyRaw.trim();
  if (body.length < 2 || body.length > 800) {
    throw new TenantAccessError('PAYSLIP_DISPUTE_REPLY_INVALID', 'Reply must be 2–800 characters');
  }
  const actor = await resolvePayrollActor(client, accountId);
  if (!actor) {
    throw new TenantAccessError('PAYROLL_FORBIDDEN', 'payroll is not available for this account');
  }
  await client.query('BEGIN');
  try {
    const locked = await client.query(`${DISPUTE_SELECT} WHERE d.id = $1 FOR UPDATE OF d`, [disputeId]);
    if (!locked.rows[0]) {
      throw new TenantAccessError('PAYSLIP_DISPUTE_NOT_FOUND', 'dispute ticket was not found');
    }
    const ticket = mapDispute(locked.rows[0] as Record<string, unknown>);
    if (ticket.status !== 'open') {
      throw new TenantAccessError('PAYSLIP_DISPUTE_CLOSED', 'This ticket is closed');
    }
    if (actor === 'staff') {
      const staff = await staffProfileForAccount(client, accountId);
      if (!staff || staff.id !== ticket.staffId) {
        throw new TenantAccessError('PAYROLL_FORBIDDEN', 'You can only reply to your own deduction ticket');
      }
    } else if (actor !== 'admin' && actor !== 'finance') {
      throw new TenantAccessError('PAYROLL_FORBIDDEN', 'You cannot reply to this ticket');
    }
    const messageId = newId();
    await client.query(
      `INSERT INTO payroll_dispute_messages (id, dispute_id, author_account_id, body)
       VALUES ($1,$2,$3,$4)`,
      [messageId, disputeId, accountId, body],
    );
    await client.query(`UPDATE payroll_disputes SET updated_at = now() WHERE id = $1`, [disputeId]);
    await audit(
      client,
      accountId,
      'payroll.dispute.reply',
      'payroll_dispute',
      disputeId,
      `replied on deduction dispute ${ticket.ticketNumber}`,
    );
    const author = await client.query(
      `SELECT display_name FROM school_accounts WHERE id = $1`,
      [accountId],
    );
    const authorName = String(author.rows[0]?.display_name ?? 'School account');
    const remindBody = `${authorName} replied on deduction ticket ${ticket.ticketNumber}.`;
    const notifyTargets = await listPayrollNotifyTargets(
      client,
      ['school_admin', 'bursar', 'accounts'],
      accountId,
    );
    const raiser = await client.query(
      `SELECT id, email_normalized, display_name, phone_e164 FROM school_accounts WHERE id = $1`,
      [ticket.raisedBy],
    );
    if (raiser.rows[0] && String(raiser.rows[0].id) !== accountId) {
      notifyTargets.push({
        accountId: String(raiser.rows[0].id),
        email: String(raiser.rows[0].email_normalized),
        displayName: String(raiser.rows[0].display_name),
        phoneE164:
          raiser.rows[0].phone_e164 == null || String(raiser.rows[0].phone_e164).trim() === ''
            ? null
            : String(raiser.rows[0].phone_e164),
      });
    }
    const unique = new Map<string, PayrollNotifyTarget>();
    for (const target of notifyTargets) unique.set(target.accountId, target);
    for (const target of unique.values()) {
      await createInAppNotification(client, {
        accountId: target.accountId,
        kind: 'system',
        title: 'Payslip dispute reply',
        body: remindBody,
        href: '/app/payroll',
        sourceType: 'payroll_dispute',
        sourceId: disputeId,
      });
    }
    await client.query('COMMIT');
    const loaded = await client.query(`${DISPUTE_SELECT} WHERE d.id = $1`, [disputeId]);
    const [dispute] = await attachDisputeMessages(client, [
      mapDispute(loaded.rows[0] as Record<string, unknown>),
    ]);
    if (!dispute) throw new TenantAccessError('PAYSLIP_DISPUTE_NOT_FOUND', 'dispute ticket was not found');
    return { dispute, notifyTargets: [...unique.values()], remindBody };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export type PayrollAdvance = {
  id: string;
  ticketNumber: string;
  staffId: string;
  staffName: string;
  amountKobo: number;
  reason: string;
  status: string;
  createdAt: string;
};

function mapAdvance(r: Record<string, unknown>): PayrollAdvance {
  return {
    id: String(r.id),
    ticketNumber: String(r.ticket_number),
    staffId: String(r.staff_id),
    staffName: `${r.given_name ?? ''} ${r.family_name ?? ''}`.trim(),
    amountKobo: Number(r.amount_kobo),
    reason: String(r.reason),
    status: String(r.status),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

async function allocateAdvanceNumber(client: PoolClient): Promise<string> {
  const yearKey = String(new Date().getUTCFullYear());
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ('payroll_advance', $1, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences
     SET next_value = next_value + 1
     WHERE kind = 'payroll_advance' AND year_key = $1
     RETURNING next_value - 1 AS n`,
    [yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate advance ticket');
  return `ADV-${yearKey}-${String(n).padStart(4, '0')}`;
}

const ADVANCE_SELECT = `SELECT a.*, s.given_name, s.family_name
     FROM payroll_advance_requests a
     JOIN staff_profiles s ON s.id = a.staff_id`;

export async function listPayrollAdvances(
  client: PoolClient,
  accountId: string,
): Promise<PayrollAdvance[]> {
  const actor = await resolvePayrollActor(client, accountId);
  if (!actor) {
    throw new TenantAccessError('PAYROLL_FORBIDDEN', 'payroll is not available for this account');
  }
  if (actor === 'admin' || actor === 'finance') {
    const result = await client.query(`${ADVANCE_SELECT} ORDER BY a.created_at DESC LIMIT 200`);
    return result.rows.map((row) => mapAdvance(row as Record<string, unknown>));
  }
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff) return [];
  const result = await client.query(
    `${ADVANCE_SELECT} WHERE a.staff_id = $1 ORDER BY a.created_at DESC`,
    [staff.id],
  );
  return result.rows.map((row) => mapAdvance(row as Record<string, unknown>));
}

export async function createPayrollAdvance(
  client: PoolClient,
  accountId: string,
  input: { amountKobo: number; reason: string },
): Promise<{
  advance: PayrollAdvance;
  notifyTargets: PayrollNotifyTarget[];
  remindBody: string;
}> {
  const actor = await resolvePayrollActor(client, accountId);
  if (actor !== 'staff' && actor !== 'admin' && actor !== 'finance') {
    throw new TenantAccessError('PAYROLL_FORBIDDEN', 'payroll is not available for this account');
  }
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff) {
    throw new TenantAccessError('PORTAL_STAFF_REQUIRED', 'A staff directory profile is required');
  }
  const amountKobo = asKobo(input.amountKobo, 'amount');
  const reason = input.reason.trim();
  if (reason.length < 10) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Explain the advance in 10–800 characters');
  }
  const id = newId();
  const ticket = await allocateAdvanceNumber(client);
  await client.query(
    `INSERT INTO payroll_advance_requests (
       id, ticket_number, staff_id, requested_by, amount_kobo, reason, status
     ) VALUES ($1,$2,$3,$4,$5,$6,'open')`,
    [id, ticket, staff.id, accountId, amountKobo, reason],
  );
  const notifyTargets = await listPayrollNotifyTargets(
    client,
    ['school_admin', 'bursar', 'accounts'],
    accountId,
  );
  const remindBody = `${staff.givenName} ${staff.familyName} requested salary advance ${ticket}. This is not a payment.`;
  for (const target of notifyTargets) {
    await createInAppNotification(client, {
      accountId: target.accountId,
      kind: 'system',
      title: 'Salary advance request',
      body: remindBody,
      href: '/app/payroll',
      sourceType: 'payroll_advance',
      sourceId: id,
    });
  }
  const loaded = await client.query(`${ADVANCE_SELECT} WHERE a.id = $1`, [id]);
  return {
    advance: mapAdvance(loaded.rows[0] as Record<string, unknown>),
    notifyTargets,
    remindBody,
  };
}

export async function decidePayrollAdvance(
  client: PoolClient,
  accountId: string,
  advanceId: string,
  status: 'accepted' | 'declined' | 'closed',
): Promise<PayrollAdvance> {
  await requirePayrollOperator(client, accountId);
  requirePayrollUuid(advanceId, 'advanceId');
  const cur = await client.query(`SELECT status, requested_by FROM payroll_advance_requests WHERE id = $1`, [
    advanceId,
  ]);
  if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Advance request not found');
  const from = String(cur.rows[0].status);
  const allowed =
    from === 'open'
      ? ['accepted', 'declined', 'closed']
      : from === 'accepted' || from === 'declined'
        ? ['closed']
        : [];
  if (!allowed.includes(status)) {
    throw new TenantAccessError('ADVANCE_STATUS', `Cannot change ${from} to ${status}`);
  }
  await client.query(
    `UPDATE payroll_advance_requests
     SET status = $2, decided_by = $3, decided_at = now()
     WHERE id = $1`,
    [advanceId, status, accountId],
  );
  await createInAppNotification(client, {
    accountId: String(cur.rows[0].requested_by),
    kind: 'system',
    title: `Salary advance ${status}`,
    body: `Your salary advance request is now ${status}. This is not a bank transfer.`,
    href: '/app/payroll',
    sourceType: 'payroll_advance',
    sourceId: advanceId,
  });
  const loaded = await client.query(`${ADVANCE_SELECT} WHERE a.id = $1`, [advanceId]);
  return mapAdvance(loaded.rows[0] as Record<string, unknown>);
}
