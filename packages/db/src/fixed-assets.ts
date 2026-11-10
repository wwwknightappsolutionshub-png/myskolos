import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type AssetEvent = {
  action: string;
  detail: string | null;
  at: string;
  actorAccountId: string;
};

export type AssetDisposal = {
  disposedOn: string;
  reason: string;
  note: string | null;
  disposedBy: string;
};

async function requireAssetAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('STORE_FORBIDDEN', 'Not allowed');
  }
}

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function isoTs(v: unknown): string {
  return new Date(String(v)).toISOString();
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
     VALUES ($1,$2,$3,'store_asset',$4,$5)`,
    [newId(), accountId, action, entityId, summary.slice(0, 240)],
  );
}

export async function addAssetEvent(
  client: PoolClient,
  assetId: string,
  accountId: string,
  action: 'register' | 'allocate' | 'reassign' | 'update' | 'dispose',
  detail?: string,
): Promise<void> {
  await client.query(
    `INSERT INTO asset_events (id, store_asset_id, actor_account_id, action, detail)
     VALUES ($1,$2,$3,$4,$5)`,
    [newId(), assetId, accountId, action, detail ?? null],
  );
}

async function loadAssetRow(client: PoolClient, assetId: string) {
  const rows = await client.query(
    `SELECT a.*, c.name AS category_name, st.display_name AS staff_name
     FROM store_assets a
     JOIN store_categories c ON c.id = a.category_id
     LEFT JOIN school_accounts st ON st.id = a.staff_account_id
     WHERE a.id = $1`,
    [assetId],
  );
  return rows.rows[0] as Record<string, unknown> | undefined;
}

function mapAsset(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    tagNumber: String(r.tag_number),
    categoryId: String(r.category_id),
    categoryName: String(r.category_name),
    description: String(r.description),
    location: String(r.location ?? ''),
    custodianType: String(r.custodian_type),
    staffAccountId: r.staff_account_id == null ? null : String(r.staff_account_id),
    staffName: r.staff_name == null ? null : String(r.staff_name),
    departmentLabel: String(r.department_label ?? ''),
    condition: String(r.condition),
    status: String(r.status),
    boughtOn: r.bought_on == null ? null : isoDate(r.bought_on),
    costKobo: r.cost_kobo == null ? null : Number(r.cost_kobo),
    serialNumber: String(r.serial_number ?? ''),
    supplier: String(r.supplier ?? ''),
  };
}

export function assetAllocateAction(
  previousType: string,
  previousStaff: string,
  previousDept: string,
  nextType: string,
  nextStaff: string,
  nextDept: string,
): 'allocate' | 'reassign' {
  if (previousType === 'none' && nextType === 'none') return 'allocate';
  const changed =
    previousType !== nextType || previousStaff !== nextStaff || previousDept !== nextDept;
  if (previousType !== 'none' && changed) return 'reassign';
  return 'allocate';
}

function assertLive(status: string): void {
  if (status === 'disposed') {
    throw new TenantAccessError('ASSET_DISPOSED', 'A disposed asset cannot be changed');
  }
}

export async function getStoreAsset(
  client: PoolClient,
  accountId: string,
  assetId: string,
): Promise<{
  asset: ReturnType<typeof mapAsset>;
  history: AssetEvent[];
  disposal: AssetDisposal | null;
}> {
  await requireAssetAdmin(client, accountId);
  const id = requireUuid(assetId, 'assetId');
  const row = await loadAssetRow(client, id);
  if (!row) throw new TenantAccessError('NOT_FOUND', 'Asset not found');
  const events = await client.query(
    `SELECT action, detail, created_at, actor_account_id
     FROM asset_events WHERE store_asset_id = $1 ORDER BY created_at ASC`,
    [id],
  );
  const disp = await client.query(
    `SELECT disposed_on, reason, note, disposed_by FROM asset_disposals WHERE store_asset_id = $1`,
    [id],
  );
  const d = disp.rows[0];
  return {
    asset: mapAsset(row),
    history: events.rows.map((e) => ({
      action: String(e.action),
      detail: e.detail ? String(e.detail) : null,
      at: isoTs(e.created_at),
      actorAccountId: String(e.actor_account_id),
    })),
    disposal: d
      ? {
          disposedOn: isoDate(d.disposed_on),
          reason: String(d.reason),
          note: d.note ? String(d.note) : null,
          disposedBy: String(d.disposed_by),
        }
      : null,
  };
}

export async function patchStoreAsset(
  client: PoolClient,
  accountId: string,
  assetId: string,
  input: {
    description?: string | undefined;
    location?: string | undefined;
    condition?: 'new' | 'good' | 'fair' | 'poor' | 'broken' | undefined;
    status?: 'in_use' | 'in_store' | 'under_repair' | undefined;
  },
) {
  await requireAssetAdmin(client, accountId);
  const id = requireUuid(assetId, 'assetId');
  const row = await loadAssetRow(client, id);
  if (!row) throw new TenantAccessError('NOT_FOUND', 'Asset not found');
  assertLive(String(row.status));
  const description =
    input.description === undefined ? String(row.description) : input.description.trim();
  if (description.length < 1 || description.length > 200) {
    throw new TenantAccessError('VALIDATION_ERROR', 'description is required');
  }
  const location = input.location === undefined ? String(row.location ?? '') : input.location.trim();
  if (location.length > 160) throw new TenantAccessError('VALIDATION_ERROR', 'location is too long');
  const condition = input.condition ?? String(row.condition);
  const status = input.status ?? String(row.status);
  await client.query(
    `UPDATE store_assets
     SET description = $2, location = $3, condition = $4, status = $5, updated_at = now()
     WHERE id = $1`,
    [id, description, location, condition, status],
  );
  await addAssetEvent(client, id, accountId, 'update', `${status} ${condition} ${location}`.trim());
  await audit(client, accountId, 'store.asset.patch', id, String(row.tag_number));
  const loaded = await loadAssetRow(client, id);
  return mapAsset(loaded as Record<string, unknown>);
}

export async function allocateStoreAsset(
  client: PoolClient,
  accountId: string,
  assetId: string,
  input: {
    custodianType: 'none' | 'staff' | 'department';
    staffAccountId?: string | undefined;
    departmentLabel?: string | undefined;
    location?: string | undefined;
  },
) {
  await requireAssetAdmin(client, accountId);
  const id = requireUuid(assetId, 'assetId');
  const row = await loadAssetRow(client, id);
  if (!row) throw new TenantAccessError('NOT_FOUND', 'Asset not found');
  assertLive(String(row.status));
  let staffId: string | null = null;
  let department = '';
  if (input.custodianType === 'staff') {
    if (!input.staffAccountId) throw new TenantAccessError('VALIDATION_ERROR', 'Pick a staff member');
    staffId = requireUuid(input.staffAccountId, 'staffAccountId');
    const staff = await client.query(
      `SELECT id FROM school_accounts WHERE id = $1 AND status = 'active'`,
      [staffId],
    );
    if (!staff.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Staff account not found');
  } else if (input.custodianType === 'department') {
    department = String(input.departmentLabel ?? '').trim();
    if (department.length < 1 || department.length > 160) {
      throw new TenantAccessError('VALIDATION_ERROR', 'Department is required');
    }
  }
  const location =
    input.location === undefined ? String(row.location ?? '') : input.location.trim().slice(0, 160);
  const eventAction: 'allocate' | 'reassign' = assetAllocateAction(
    String(row.custodian_type),
    row.staff_account_id == null ? '' : String(row.staff_account_id),
    String(row.department_label ?? ''),
    input.custodianType,
    staffId ?? '',
    department,
  );
  await client.query(
    `UPDATE store_assets
     SET custodian_type = $2, staff_account_id = $3, department_label = $4, location = $5, updated_at = now()
     WHERE id = $1`,
    [id, input.custodianType, staffId, department, location],
  );
  const detail =
    input.custodianType === 'staff'
      ? `staff ${staffId}`
      : input.custodianType === 'department'
        ? `department ${department}`
        : 'unassigned';
  await addAssetEvent(client, id, accountId, eventAction, detail);
  await audit(client, accountId, `store.asset.${eventAction}`, id, `${row.tag_number} ${detail}`);
  const loaded = await loadAssetRow(client, id);
  return mapAsset(loaded as Record<string, unknown>);
}

export async function disposeStoreAsset(
  client: PoolClient,
  accountId: string,
  assetId: string,
  input: { reason: string; disposedOn: string; note?: string | undefined },
) {
  await requireAssetAdmin(client, accountId);
  const id = requireUuid(assetId, 'assetId');
  const row = await loadAssetRow(client, id);
  if (!row) throw new TenantAccessError('NOT_FOUND', 'Asset not found');
  assertLive(String(row.status));
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 2 || reason.length > 400) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Disposal reason is required');
  }
  const disposedOn = String(input.disposedOn ?? '').trim();
  if (!ISO_DATE.test(disposedOn)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'disposedOn must be YYYY-MM-DD');
  }
  const note = input.note ? String(input.note).trim().slice(0, 800) : null;
  try {
    await client.query(
      `INSERT INTO asset_disposals (id, store_asset_id, disposed_on, reason, note, disposed_by)
       VALUES ($1,$2,$3::date,$4,$5,$6)`,
      [newId(), id, disposedOn, reason, note, accountId],
    );
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '23505') throw new TenantAccessError('ASSET_DISPOSED', 'This asset is already disposed');
    throw err;
  }
  await client.query(
    `UPDATE store_assets
     SET status = 'disposed', custodian_type = 'none', staff_account_id = NULL, department_label = '',
         updated_at = now()
     WHERE id = $1`,
    [id],
  );
  await addAssetEvent(client, id, accountId, 'dispose', `${disposedOn} ${reason}`);
  await audit(client, accountId, 'store.asset.dispose', id, `${row.tag_number} ${reason}`);
  return getStoreAsset(client, accountId, id);
}
