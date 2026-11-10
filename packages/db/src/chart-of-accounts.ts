import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE_RE = /^[0-9A-Za-z][0-9A-Za-z.-]{2,15}$/;
const CHART_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'] as const;

export type ChartAccountType = (typeof CHART_TYPES)[number];

export type ChartAccount = {
  id: string;
  code: string;
  name: string;
  type: ChartAccountType;
  parentId: string | null;
  active: boolean;
  system: boolean;
  depth: number;
  postedLineCount: number;
};

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

export function requireChartCode(value: string): string {
  const code = String(value ?? '').trim();
  if (!CODE_RE.test(code)) {
    throw new TenantAccessError(
      'CHART_CODE_INVALID',
      'account code must be 3–16 letters, digits, dots or hyphens',
    );
  }
  return code;
}

export function requireChartType(value: string): ChartAccountType {
  const type = String(value ?? '').trim() as ChartAccountType;
  if (!CHART_TYPES.includes(type)) {
    throw new TenantAccessError(
      'CHART_TYPE_INVALID',
      'type must be asset, liability, equity, income or expense',
    );
  }
  return type;
}

function requireName(value: string): string {
  const name = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 80);
  if (name.length < 3) {
    throw new TenantAccessError('CHART_NAME_INVALID', 'name must be 3–80 characters');
  }
  return name;
}

async function requireChartStaff(client: PoolClient, accountId: string): Promise<void> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const bursar = await accountHasRole(client, accountId, 'bursar');
  const accounts = await accountHasRole(client, accountId, 'accounts');
  if (!admin && !bursar && !accounts) {
    throw new TenantAccessError(
      'FEE_ADMIN_REQUIRED',
      'Accounts & Ledger operations require school_admin, bursar, or accounts',
    );
  }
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
     VALUES ($1,$2,$3,'chart_of_accounts',$4,$5)`,
    [newId(), accountId, action, entityId, summary],
  );
}

const SELECT_SQL = `
  SELECT c.id, c.code, c.name, c.type, c.parent_id, c.active, c.system,
         COALESCE(p.n, 0)::int AS posted_n
  FROM chart_of_accounts c
  LEFT JOIN (
    SELECT account_code, count(*)::int AS n
    FROM ledger_journal_lines
    GROUP BY account_code
  ) p ON p.account_code = c.code
`;

function mapRow(r: Record<string, unknown>, depth: number): ChartAccount {
  return {
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    type: r.type as ChartAccountType,
    parentId: r.parent_id == null ? null : String(r.parent_id),
    active: Boolean(r.active),
    system: Boolean(r.system),
    depth,
    postedLineCount: Number(r.posted_n ?? 0),
  };
}

async function loadOne(client: PoolClient, id: string): Promise<ChartAccount> {
  const row = await client.query(`${SELECT_SQL} WHERE c.id = $1`, [id]);
  if (!row.rows[0]) throw new TenantAccessError('CHART_NOT_FOUND', 'account not found');
  return mapRow(row.rows[0] as Record<string, unknown>, 0);
}

async function assertParent(
  client: PoolClient,
  parentId: string | null,
  type: ChartAccountType,
  selfId: string | null,
): Promise<string | null> {
  if (!parentId) return null;
  if (selfId && parentId === selfId) {
    throw new TenantAccessError('CHART_PARENT_SELF', 'an account cannot be its own parent');
  }
  const parent = await client.query(
    `SELECT id, type, active FROM chart_of_accounts WHERE id = $1`,
    [parentId],
  );
  if (!parent.rows[0]) throw new TenantAccessError('CHART_PARENT_NOT_FOUND', 'parent account not found');
  if (String(parent.rows[0].type) !== type) {
    throw new TenantAccessError('CHART_PARENT_TYPE', 'parent must have the same account type');
  }
  if (!parent.rows[0].active) {
    throw new TenantAccessError('CHART_PARENT_INACTIVE', 'parent account is inactive');
  }
  if (selfId) {
    const cycle = await client.query(
      `WITH RECURSIVE walk AS (
         SELECT parent_id AS id FROM chart_of_accounts WHERE id = $1
         UNION ALL
         SELECT c.parent_id FROM chart_of_accounts c
         JOIN walk w ON c.id = w.id
         WHERE c.parent_id IS NOT NULL
       )
       SELECT 1 FROM walk WHERE id = $2 LIMIT 1`,
      [parentId, selfId],
    );
    if (cycle.rows[0]) {
      throw new TenantAccessError('CHART_CYCLE', 'that parent would create a circular hierarchy');
    }
  }
  return parentId;
}

export async function listChartOfAccounts(
  client: PoolClient,
  accountId: string,
): Promise<ChartAccount[]> {
  await requireChartStaff(client, accountId);
  const rows = await client.query(SELECT_SQL);
  const byParent = new Map<string | null, Array<Record<string, unknown>>>();
  for (const r of rows.rows as Array<Record<string, unknown>>) {
    const key = r.parent_id == null ? null : String(r.parent_id);
    const list = byParent.get(key) ?? [];
    list.push(r);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => String(a.code).localeCompare(String(b.code)));
  }
  const out: ChartAccount[] = [];
  const walk = (parentKey: string | null, depth: number) => {
    for (const r of byParent.get(parentKey) ?? []) {
      out.push(mapRow(r, depth));
      walk(String(r.id), depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export async function getChartAccount(
  client: PoolClient,
  accountId: string,
  chartAccountId: string,
): Promise<ChartAccount> {
  await requireChartStaff(client, accountId);
  return loadOne(client, requireUuid(chartAccountId, 'accountId'));
}

export async function createChartAccount(
  client: PoolClient,
  accountId: string,
  input: { code?: string; name?: string; type?: string; parentId?: string | null },
): Promise<ChartAccount> {
  await requireChartStaff(client, accountId);
  const code = requireChartCode(String(input.code ?? ''));
  const name = requireName(String(input.name ?? ''));
  const type = requireChartType(String(input.type ?? ''));
  const parentRaw = input.parentId == null || String(input.parentId).trim() === '' ? null : String(input.parentId);
  const parentId = parentRaw ? requireUuid(parentRaw, 'parentId') : null;

  await client.query('BEGIN');
  try {
    const resolvedParent = await assertParent(client, parentId, type, null);
    const id = newId();
    try {
      await client.query(
        `INSERT INTO chart_of_accounts (id, code, name, type, parent_id, active, system, created_by)
         VALUES ($1,$2,$3,$4,$5,TRUE,FALSE,$6)`,
        [id, code, name, type, resolvedParent, accountId],
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new TenantAccessError('CHART_CODE_DUPLICATE', 'that account code already exists');
      }
      throw err;
    }
    await audit(client, accountId, 'chart.account.create', id, `Created ${code} ${name} (${type})`);
    await client.query('COMMIT');
    return loadOne(client, id);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function patchChartAccount(
  client: PoolClient,
  accountId: string,
  chartAccountId: string,
  input: { name?: string | null; parentId?: string | null; code?: unknown; type?: unknown },
): Promise<ChartAccount> {
  await requireChartStaff(client, accountId);
  const id = requireUuid(chartAccountId, 'accountId');
  if (input.code !== undefined) {
    throw new TenantAccessError('CHART_CODE_IMMUTABLE', 'account code cannot be changed');
  }
  if (input.type !== undefined) {
    throw new TenantAccessError('CHART_TYPE_IMMUTABLE', 'account type cannot be changed');
  }

  await client.query('BEGIN');
  try {
    const existing = await client.query(
      `SELECT id, code, name, type, parent_id FROM chart_of_accounts WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!existing.rows[0]) throw new TenantAccessError('CHART_NOT_FOUND', 'account not found');
    const current = existing.rows[0] as Record<string, unknown>;
    const name =
      input.name === undefined ? String(current.name) : requireName(String(input.name ?? ''));
    let parentId = current.parent_id == null ? null : String(current.parent_id);
    if (input.parentId !== undefined) {
      const raw = input.parentId == null || String(input.parentId).trim() === '' ? null : String(input.parentId);
      parentId = raw ? requireUuid(raw, 'parentId') : null;
      parentId = await assertParent(client, parentId, current.type as ChartAccountType, id);
    }
    await client.query(
      `UPDATE chart_of_accounts SET name = $2, parent_id = $3, updated_at = now() WHERE id = $1`,
      [id, name, parentId],
    );
    await audit(
      client,
      accountId,
      'chart.account.update',
      id,
      `Updated ${String(current.code)} name/parent`,
    );
    await client.query('COMMIT');
    return loadOne(client, id);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function setChartAccountActive(
  client: PoolClient,
  accountId: string,
  chartAccountId: string,
  active: boolean,
): Promise<ChartAccount> {
  await requireChartStaff(client, accountId);
  const id = requireUuid(chartAccountId, 'accountId');
  await client.query('BEGIN');
  try {
    const existing = await client.query(
      `SELECT id, code, active FROM chart_of_accounts WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!existing.rows[0]) throw new TenantAccessError('CHART_NOT_FOUND', 'account not found');
    await client.query(
      `UPDATE chart_of_accounts SET active = $2, updated_at = now() WHERE id = $1`,
      [id, active],
    );
    await audit(
      client,
      accountId,
      active ? 'chart.account.activate' : 'chart.account.deactivate',
      id,
      `${active ? 'Activated' : 'Deactivated'} ${String(existing.rows[0].code)}`,
    );
    await client.query('COMMIT');
    return loadOne(client, id);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function assertChartCodesActiveForPost(
  client: PoolClient,
  lines: Array<{ account: { code: string } }>,
): Promise<void> {
  const codes = [...new Set(lines.map((l) => String(l.account.code)))];
  if (codes.length === 0) return;
  const rows = await client.query(
    `SELECT code, active FROM chart_of_accounts WHERE code = ANY($1::text[])`,
    [codes],
  );
  const byCode = new Map(rows.rows.map((r) => [String(r.code), Boolean(r.active)]));
  for (const code of codes) {
    if (!byCode.has(code)) {
      throw new TenantAccessError('CHART_ACCOUNT_MISSING', `ledger account ${code} is not on the chart`);
    }
    if (!byCode.get(code)) {
      throw new TenantAccessError('CHART_ACCOUNT_INACTIVE', `ledger account ${code} is inactive`);
    }
  }
}
