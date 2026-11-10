import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { addAssetEvent } from './fixed-assets.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const ITEM_CATEGORIES = [
  'Uniforms',
  'Textbooks',
  'Stationery',
  'Laboratory',
  'Sports',
  'ICT',
  'Cleaning',
  'Kitchen',
  'Other',
] as const;
const ASSET_CATEGORIES = [
  'Computers & ICT',
  'Furniture',
  'Laboratory',
  'Vehicles',
  'Sports',
  'Other',
] as const;

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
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
    [newId(), accountId, action, entityType, entityId, summary.slice(0, 240)],
  );
}

export async function storeCaps(client: PoolClient, accountId: string) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const storekeeper = await accountHasRole(client, accountId, 'storekeeper');
  const parent = await accountHasRole(client, accountId, 'parent');
  const student = await accountHasRole(client, accountId, 'student');
  return {
    admin,
    storekeeper,
    parent,
    student,
    canRead: admin || storekeeper,
    canOps: admin || storekeeper,
    canWriteOff: admin,
    canAssets: admin,
    canApproveCount: admin,
    canPriceList: admin || storekeeper || parent || student,
  };
}

async function requireStoreCap(
  client: PoolClient,
  accountId: string,
  key: 'canRead' | 'canOps' | 'canWriteOff' | 'canAssets' | 'canApproveCount' | 'canPriceList',
) {
  const caps = await storeCaps(client, accountId);
  if (!caps[key]) throw new TenantAccessError('STORE_FORBIDDEN', 'Not allowed');
  return caps;
}

async function ensureCategories(client: PoolClient, accountId: string): Promise<void> {
  for (const name of ITEM_CATEGORIES) {
    await client.query(
      `INSERT INTO store_categories (id, kind, name, is_system, created_by)
       SELECT $1, 'item', $2, true, $3
       WHERE NOT EXISTS (
         SELECT 1 FROM store_categories WHERE kind = 'item' AND lower(name) = lower($2)
       )`,
      [newId(), name, accountId],
    );
  }
  for (const name of ASSET_CATEGORIES) {
    await client.query(
      `INSERT INTO store_categories (id, kind, name, is_system, created_by)
       SELECT $1, 'asset', $2, true, $3
       WHERE NOT EXISTS (
         SELECT 1 FROM store_categories WHERE kind = 'asset' AND lower(name) = lower($2)
       )`,
      [newId(), name, accountId],
    );
  }
}

function parseSizes(raw?: string): string[] {
  const parts = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 40);
  return parts.length ? parts : [''];
}

function displaySize(label: string): string {
  return label.trim() ? label : '—';
}

async function currentTerm(client: PoolClient): Promise<{ id: string; academicYearId: string }> {
  const row = await client.query(
    `SELECT id, academic_year_id FROM academic_terms
     WHERE CURRENT_DATE BETWEEN starts_on AND ends_on
     ORDER BY starts_on DESC LIMIT 1`,
  );
  if (!row.rows[0]) throw new TenantAccessError('STORE_NO_TERM', 'No academic term is current');
  return { id: String(row.rows[0].id), academicYearId: String(row.rows[0].academic_year_id) };
}

async function lockSize(client: PoolClient, sizeId: string) {
  const row = await client.query(
    `SELECT s.*, i.status AS item_status, i.name AS item_name, i.unit, i.selling_price_kobo AS item_price
     FROM store_item_sizes s
     JOIN store_items i ON i.id = s.item_id
     WHERE s.id = $1 FOR UPDATE OF s`,
    [sizeId],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Size not found');
  if (String(row.rows[0].item_status) === 'stopped') {
    throw new TenantAccessError('STORE_STOPPED', 'This item is no longer stocked');
  }
  return row.rows[0] as Record<string, unknown>;
}

function sizePrice(row: Record<string, unknown>): number | null {
  if (row.selling_price_kobo != null) return Number(row.selling_price_kobo);
  if (row.item_price != null) return Number(row.item_price);
  return null;
}

async function insertMovement(
  client: PoolClient,
  accountId: string,
  input: {
    itemId: string;
    sizeId: string;
    kind: string;
    qty: number;
    unitCostKobo?: number | null | undefined;
    supplier?: string | undefined;
    deliveryNote?: string | undefined;
    issuedToType?: string | null | undefined;
    studentId?: string | null | undefined;
    staffAccountId?: string | null | undefined;
    departmentLabel?: string | undefined;
    classGroupId?: string | null | undefined;
    note?: string | undefined;
    receiptNo?: string | undefined;
    reason?: string | undefined;
    ledgerChargeId?: string | null | undefined;
    locationId?: string | null | undefined;
    requisitionId?: string | null | undefined;
    packId?: string | null | undefined;
  },
): Promise<string> {
  const id = newId();
  await client.query(
    `INSERT INTO store_movements (
       id, item_id, size_id, kind, qty, unit_cost_kobo, supplier, delivery_note,
       issued_to_type, student_id, staff_account_id, department_label, class_group_id,
       note, receipt_no, reason, ledger_charge_id, created_by,
       location_id, requisition_id, pack_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
    [
      id,
      input.itemId,
      input.sizeId,
      input.kind,
      input.qty,
      input.unitCostKobo ?? null,
      (input.supplier ?? '').slice(0, 160),
      (input.deliveryNote ?? '').slice(0, 80),
      input.issuedToType ?? null,
      input.studentId ?? null,
      input.staffAccountId ?? null,
      (input.departmentLabel ?? '').slice(0, 160),
      input.classGroupId ?? null,
      (input.note ?? '').slice(0, 500),
      (input.receiptNo ?? '').slice(0, 80),
      (input.reason ?? '').slice(0, 500),
      input.ledgerChargeId ?? null,
      accountId,
      input.locationId ?? null,
      input.requisitionId ?? null,
      input.packId ?? null,
    ],
  );
  return id;
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function excelSpreadsheet(sheetName: string, headers: string[], rows: string[][]): {
  filename: string;
  contentType: string;
  body: string;
} {
  const head = headers
    .map((h) => `<Cell><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`)
    .join('');
  const bodyRows = rows
    .map(
      (r) =>
        `<Row>${r.map((c) => `<Cell><Data ss:Type="String">${xmlEscape(c)}</Data></Cell>`).join('')}</Row>`,
    )
    .join('');
  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="${xmlEscape(sheetName.slice(0, 31))}"><Table>
<Row>${head}</Row>${bodyRows}
</Table></Worksheet></Workbook>`;
  return {
    filename: `${sheetName.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40)}.xls`,
    contentType: 'application/vnd.ms-excel; charset=utf-8',
    body: xml,
  };
}

export async function storeContext(client: PoolClient, accountId: string) {
  const caps = await requireStoreCap(client, accountId, 'canPriceList');
  if (caps.canRead) await ensureCategories(client, accountId);
  const settings = await client.query(`SELECT parent_price_list FROM store_settings WHERE id = 1`);
  const cats = caps.canRead
    ? await client.query(`SELECT id, kind, name, is_system FROM store_categories ORDER BY kind, name`)
    : { rows: [] as Record<string, unknown>[] };
  return {
    caps,
    parentPriceList: Boolean(settings.rows[0]?.parent_price_list),
    categories: cats.rows.map((r) => ({
      id: String(r.id),
      kind: String(r.kind),
      name: String(r.name),
      isSystem: Boolean(r.is_system),
    })),
  };
}

export async function patchStoreSettings(
  client: PoolClient,
  accountId: string,
  parentPriceList: boolean,
) {
  await requireStoreCap(client, accountId, 'canOps');
  await client.query(`UPDATE store_settings SET parent_price_list = $1, updated_at = now() WHERE id = 1`, [
    parentPriceList,
  ]);
  await audit(
    client,
    accountId,
    'store.settings',
    'store_settings',
    '00000000-0000-4000-8000-000000000001',
    parentPriceList ? 'on' : 'off',
  );
  return storeContext(client, accountId);
}

export async function createStoreCategory(
  client: PoolClient,
  accountId: string,
  input: { kind: 'item' | 'asset'; name: string },
) {
  if (input.kind === 'asset') await requireStoreCap(client, accountId, 'canAssets');
  else await requireStoreCap(client, accountId, 'canOps');
  const name = input.name.trim();
  const id = newId();
  try {
    await client.query(
      `INSERT INTO store_categories (id, kind, name, is_system, created_by) VALUES ($1,$2,$3,false,$4)`,
      [id, input.kind, name, accountId],
    );
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (code === '23505') throw new TenantAccessError('STORE_CATEGORY_EXISTS', 'That category already exists');
    throw err;
  }
  await audit(client, accountId, 'store.category.create', 'store_category', id, name);
  return { id, kind: input.kind, name, isSystem: false };
}

export async function listStoreItems(
  client: PoolClient,
  accountId: string,
  input: { q?: string; categoryId?: string; lowOnly?: boolean },
) {
  await requireStoreCap(client, accountId, 'canRead');
  const params: unknown[] = [];
  const clauses = [`i.status = 'active'`];
  if (input.q && input.q.trim()) {
    params.push(`%${input.q.trim().slice(0, 80).replace(/[%_]/g, '')}%`);
    clauses.push(
      `(i.name ILIKE $${params.length} OR COALESCE(i.code,'') ILIKE $${params.length})`,
    );
  }
  if (input.categoryId) {
    params.push(requireUuid(input.categoryId, 'categoryId'));
    clauses.push(`i.category_id = $${params.length}`);
  }
  if (input.lowOnly) {
    clauses.push(
      `i.reorder_qty > 0 AND (SELECT COALESCE(sum(s.qty),0) FROM store_item_sizes s WHERE s.item_id = i.id) <= i.reorder_qty`,
    );
  }
  const rows = await client.query(
    `SELECT i.*, c.name AS category_name,
            (SELECT COALESCE(sum(s.qty),0)::int FROM store_item_sizes s WHERE s.item_id = i.id) AS qty,
            (SELECT COALESCE(sum(s.qty * s.avg_cost_kobo),0)::bigint FROM store_item_sizes s WHERE s.item_id = i.id) AS value_kobo,
            (SELECT min(COALESCE(s.selling_price_kobo, i.selling_price_kobo))
               FROM store_item_sizes s WHERE s.item_id = i.id) AS list_price_kobo
     FROM store_items i
     JOIN store_categories c ON c.id = i.category_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY i.name`,
    params,
  );
  const items = rows.rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    categoryId: String(r.category_id),
    categoryName: String(r.category_name),
    code: r.code == null ? null : String(r.code),
    unit: String(r.unit),
    qty: Number(r.qty ?? 0),
    reorderQty: Number(r.reorder_qty ?? 0),
    sellingPriceKobo: r.list_price_kobo == null ? null : Number(r.list_price_kobo),
    valueKobo: Number(r.value_kobo ?? 0),
  }));
  const worth = items.reduce((n, i) => n + i.valueKobo, 0);
  return { items, summary: { count: items.length, valueKobo: worth } };
}

export async function getStoreItem(client: PoolClient, accountId: string, itemId: string) {
  await requireStoreCap(client, accountId, 'canRead');
  requireUuid(itemId, 'itemId');
  const row = await client.query(
    `SELECT i.*, c.name AS category_name
     FROM store_items i JOIN store_categories c ON c.id = i.category_id
     WHERE i.id = $1`,
    [itemId],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Item not found');
  const r = row.rows[0];
  const sizes = await client.query(
    `SELECT * FROM store_item_sizes WHERE item_id = $1 ORDER BY size_label`,
    [itemId],
  );
  const moves = await client.query(
    `SELECT m.*, a.display_name AS actor, s.size_label
     FROM store_movements m
     JOIN school_accounts a ON a.id = m.created_by
     JOIN store_item_sizes s ON s.id = m.size_id
     WHERE m.item_id = $1
     ORDER BY m.created_at DESC LIMIT 80`,
    [itemId],
  );
  const qty = sizes.rows.reduce((n, s) => n + Number(s.qty ?? 0), 0);
  const valueKobo = sizes.rows.reduce((n, s) => n + Number(s.qty ?? 0) * Number(s.avg_cost_kobo ?? 0), 0);
  return {
    id: String(r.id),
    name: String(r.name),
    categoryId: String(r.category_id),
    categoryName: String(r.category_name),
    code: r.code == null ? null : String(r.code),
    unit: String(r.unit),
    reorderQty: Number(r.reorder_qty ?? 0),
    sellingPriceKobo: r.selling_price_kobo == null ? null : Number(r.selling_price_kobo),
    notes: String(r.notes ?? ''),
    status: String(r.status),
    qty,
    valueKobo,
    sizes: sizes.rows.map((s) => ({
      id: String(s.id),
      label: displaySize(String(s.size_label ?? '')),
      sizeLabel: String(s.size_label ?? ''),
      qty: Number(s.qty ?? 0),
      sellingPriceKobo: s.selling_price_kobo == null ? (r.selling_price_kobo == null ? null : Number(r.selling_price_kobo)) : Number(s.selling_price_kobo),
      avgCostKobo: Number(s.avg_cost_kobo ?? 0),
      lastCountedOn: s.last_counted_on == null ? null : isoDate(s.last_counted_on),
    })),
    history: moves.rows.map((m) => ({
      id: String(m.id),
      kind: String(m.kind),
      sizeLabel: displaySize(String(m.size_label ?? '')),
      qty: Number(m.qty),
      actor: String(m.actor),
      note: String(m.note ?? m.reason ?? m.delivery_note ?? m.supplier ?? ''),
      createdAt: new Date(String(m.created_at)).toISOString(),
    })),
  };
}

export async function createStoreItem(
  client: PoolClient,
  accountId: string,
  input: {
    name: string;
    categoryId: string;
    code?: string;
    unit?: string;
    reorderQty?: number;
    sellingPriceKobo?: number | null;
    sizes?: string;
    notes?: string;
  },
) {
  await requireStoreCap(client, accountId, 'canOps');
  const categoryId = requireUuid(input.categoryId, 'categoryId');
  const cat = await client.query(`SELECT id FROM store_categories WHERE id = $1 AND kind = 'item'`, [
    categoryId,
  ]);
  if (!cat.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Category not found');
  const id = newId();
  const unit = (input.unit ?? 'piece').trim() || 'piece';
  const code = input.code?.trim() ? input.code.trim() : null;
  try {
    await client.query(
      `INSERT INTO store_items (
         id, name, category_id, code, unit, reorder_qty, selling_price_kobo, notes, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        input.name.trim(),
        categoryId,
        code,
        unit,
        input.reorderQty ?? 0,
        input.sellingPriceKobo ?? null,
        (input.notes ?? '').trim(),
        accountId,
      ],
    );
  } catch (err) {
    const pg = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (pg === '23505') throw new TenantAccessError('STORE_CODE_IN_USE', 'That item code is already used');
    throw err;
  }
  const labels = parseSizes(input.sizes);
  for (const label of labels) {
    await client.query(
      `INSERT INTO store_item_sizes (id, item_id, size_label, selling_price_kobo)
       VALUES ($1,$2,$3,$4)`,
      [newId(), id, label, input.sellingPriceKobo ?? null],
    );
  }
  await audit(client, accountId, 'store.item.create', 'store_item', id, input.name.trim());
  return getStoreItem(client, accountId, id);
}

export async function patchStoreItem(
  client: PoolClient,
  accountId: string,
  itemId: string,
  input: {
    name?: string | undefined;
    categoryId?: string | undefined;
    code?: string | null | undefined;
    unit?: string | undefined;
    reorderQty?: number | undefined;
    sellingPriceKobo?: number | null | undefined;
    notes?: string | undefined;
  },
) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(itemId, 'itemId');
  const cur = await client.query(`SELECT * FROM store_items WHERE id = $1`, [itemId]);
  if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Item not found');
  const row = cur.rows[0];
  const name = input.name !== undefined ? input.name.trim() : String(row.name);
  const categoryId =
    input.categoryId !== undefined ? requireUuid(input.categoryId, 'categoryId') : String(row.category_id);
  const code = input.code === undefined ? row.code : input.code;
  const unit = input.unit !== undefined ? input.unit.trim() : String(row.unit);
  const reorderQty = input.reorderQty !== undefined ? input.reorderQty : Number(row.reorder_qty);
  const price =
    input.sellingPriceKobo !== undefined ? input.sellingPriceKobo : row.selling_price_kobo;
  const notes = input.notes !== undefined ? input.notes.trim() : String(row.notes ?? '');
  await client.query(
    `UPDATE store_items
     SET name = $2, category_id = $3, code = $4, unit = $5, reorder_qty = $6,
         selling_price_kobo = $7, notes = $8, updated_at = now()
     WHERE id = $1`,
    [itemId, name, categoryId, code, unit, reorderQty, price, notes],
  );
  await audit(client, accountId, 'store.item.patch', 'store_item', itemId, name);
  return getStoreItem(client, accountId, itemId);
}

export async function stopStoreItem(client: PoolClient, accountId: string, itemId: string) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(itemId, 'itemId');
  const res = await client.query(
    `UPDATE store_items SET status = 'stopped', updated_at = now() WHERE id = $1 AND status = 'active' RETURNING id`,
    [itemId],
  );
  if (!res.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Item not found');
  await audit(client, accountId, 'store.item.stop', 'store_item', itemId, 'stopped');
  return getStoreItem(client, accountId, itemId);
}

export async function addStoreSize(
  client: PoolClient,
  accountId: string,
  itemId: string,
  sizeLabel: string,
) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(itemId, 'itemId');
  const item = await client.query(`SELECT selling_price_kobo, status FROM store_items WHERE id = $1`, [
    itemId,
  ]);
  if (!item.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Item not found');
  if (String(item.rows[0].status) === 'stopped') {
    throw new TenantAccessError('STORE_STOPPED', 'This item is no longer stocked');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO store_item_sizes (id, item_id, size_label, selling_price_kobo) VALUES ($1,$2,$3,$4)`,
      [id, itemId, sizeLabel.trim(), item.rows[0].selling_price_kobo],
    );
  } catch (err) {
    const pg = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (pg === '23505') throw new TenantAccessError('STORE_SIZE_EXISTS', 'That size already exists');
    throw err;
  }
  return getStoreItem(client, accountId, itemId);
}

export async function patchStoreSize(
  client: PoolClient,
  accountId: string,
  sizeId: string,
  sellingPriceKobo: number | null,
) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(sizeId, 'sizeId');
  const res = await client.query(
    `UPDATE store_item_sizes SET selling_price_kobo = $2 WHERE id = $1 RETURNING item_id`,
    [sizeId, sellingPriceKobo],
  );
  if (!res.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Size not found');
  return getStoreItem(client, accountId, String(res.rows[0].item_id));
}

export async function receiveStoreStock(
  client: PoolClient,
  accountId: string,
  itemId: string,
  input: {
    sizeId: string;
    qty: number;
    unitCostKobo?: number;
    supplier?: string;
    deliveryNote?: string;
  },
) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(itemId, 'itemId');
  const size = await lockSize(client, requireUuid(input.sizeId, 'sizeId'));
  if (String(size.item_id) !== itemId) throw new TenantAccessError('NOT_FOUND', 'Size not found');
  const oldQty = Number(size.qty);
  const oldAvg = Number(size.avg_cost_kobo ?? 0);
  const cost = input.unitCostKobo;
  let nextAvg = oldAvg;
  if (cost != null && cost > 0) {
    nextAvg = oldQty + input.qty === 0 ? cost : Math.round((oldQty * oldAvg + input.qty * cost) / (oldQty + input.qty));
  }
  await client.query(`UPDATE store_item_sizes SET qty = qty + $2, avg_cost_kobo = $3 WHERE id = $1`, [
    input.sizeId,
    input.qty,
    nextAvg,
  ]);
  await insertMovement(client, accountId, {
    itemId,
    sizeId: input.sizeId,
    kind: 'receive',
    qty: input.qty,
    unitCostKobo: cost ?? null,
    supplier: input.supplier,
    deliveryNote: input.deliveryNote,
  });
  await audit(client, accountId, 'store.receive', 'store_item', itemId, String(input.qty));
  return getStoreItem(client, accountId, itemId);
}

export async function issueStoreStock(
  client: PoolClient,
  accountId: string,
  itemId: string,
  input: {
    sizeId: string;
    qty: number;
    issuedTo: 'student' | 'staff' | 'department';
    studentId?: string;
    staffAccountId?: string;
    classGroupId?: string;
    departmentLabel?: string;
    note?: string;
    locationId?: string;
    requisitionId?: string;
    packId?: string;
  },
) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(itemId, 'itemId');
  const size = await lockSize(client, requireUuid(input.sizeId, 'sizeId'));
  if (String(size.item_id) !== itemId) throw new TenantAccessError('NOT_FOUND', 'Size not found');
  if (Number(size.qty) < input.qty) {
    throw new TenantAccessError('STORE_STOCK_SHORT', 'Not enough stock');
  }
  let studentId: string | null = null;
  let staffAccountId: string | null = null;
  let classGroupId: string | null = null;
  let departmentLabel = '';
  if (input.issuedTo === 'student') {
    studentId = requireUuid(input.studentId ?? '', 'studentId');
  } else if (input.issuedTo === 'staff') {
    staffAccountId = requireUuid(input.staffAccountId ?? '', 'staffAccountId');
  } else {
    if (input.classGroupId) {
      classGroupId = requireUuid(input.classGroupId, 'classGroupId');
      const cg = await client.query(`SELECT name FROM class_groups WHERE id = $1`, [classGroupId]);
      if (!cg.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Class not found');
      departmentLabel = String(cg.rows[0].name);
    } else if (input.departmentLabel?.trim()) {
      departmentLabel = input.departmentLabel.trim();
    } else {
      throw new TenantAccessError('VALIDATION_ERROR', 'Pick a class or department');
    }
  }
  await client.query(`UPDATE store_item_sizes SET qty = qty - $2 WHERE id = $1`, [
    input.sizeId,
    input.qty,
  ]);
  const issueMove: Parameters<typeof insertMovement>[2] = {
    itemId,
    sizeId: input.sizeId,
    kind: 'issue',
    qty: -input.qty,
    issuedToType: input.issuedTo,
    studentId,
    staffAccountId,
    classGroupId,
    departmentLabel,
    note: input.note,
  };
  if (input.locationId) issueMove.locationId = input.locationId;
  if (input.requisitionId) issueMove.requisitionId = input.requisitionId;
  if (input.packId) issueMove.packId = input.packId;
  await insertMovement(client, accountId, issueMove);
  await audit(client, accountId, 'store.issue', 'store_item', itemId, String(input.qty));
  return getStoreItem(client, accountId, itemId);
}

export async function sellStoreStock(
  client: PoolClient,
  accountId: string,
  itemId: string,
  input: { sizeId: string; qty: number; studentId: string; receiptNo?: string },
) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(itemId, 'itemId');
  const size = await lockSize(client, requireUuid(input.sizeId, 'sizeId'));
  if (String(size.item_id) !== itemId) throw new TenantAccessError('NOT_FOUND', 'Size not found');
  if (Number(size.qty) < input.qty) {
    throw new TenantAccessError('STORE_STOCK_SHORT', 'Not enough stock');
  }
  const unitPrice = sizePrice(size);
  if (unitPrice == null || unitPrice <= 0) {
    throw new TenantAccessError('STORE_NOT_FOR_SALE', 'Set a selling price before selling');
  }
  const studentId = requireUuid(input.studentId, 'studentId');
  const term = await currentTerm(client);
  const enrolled = await client.query(
    `SELECT e.class_group_id
     FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     WHERE e.student_id = $1 AND e.academic_year_id = $2 AND e.status = 'enrolled' AND sp.status = 'active'`,
    [studentId, term.academicYearId],
  );
  if (!enrolled.rows[0]) {
    throw new TenantAccessError('CHARGE_INELIGIBLE', 'Student is not enrolled in the current year');
  }
  const amount = unitPrice * input.qty;
  const chargeId = newId();
  const sizeLabel = displaySize(String(size.size_label ?? ''));
  const chargeName = `Store — ${String(size.item_name)}${sizeLabel === '—' ? '' : ` ${sizeLabel}`}`.slice(0, 160);
  await client.query(
    `INSERT INTO student_charges (
       id, student_id, academic_year_id, academic_term_id, class_group_id,
       name, amount_kobo, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      chargeId,
      studentId,
      term.academicYearId,
      term.id,
      enrolled.rows[0].class_group_id,
      chargeName,
      amount,
      accountId,
    ],
  );
  await client.query(`UPDATE store_item_sizes SET qty = qty - $2 WHERE id = $1`, [
    input.sizeId,
    input.qty,
  ]);
  await insertMovement(client, accountId, {
    itemId,
    sizeId: input.sizeId,
    kind: 'sale',
    qty: -input.qty,
    issuedToType: 'student',
    studentId,
    receiptNo: input.receiptNo,
    ledgerChargeId: chargeId,
  });
  await audit(client, accountId, 'store.sell', 'store_item', itemId, chargeName);
  return { item: await getStoreItem(client, accountId, itemId), ledgerChargeId: chargeId, billedKobo: amount };
}

export async function returnStoreStock(
  client: PoolClient,
  accountId: string,
  itemId: string,
  input: {
    sizeId: string;
    qty: number;
    returnedBy: 'student' | 'staff' | 'department';
    studentId?: string;
    staffAccountId?: string;
    classGroupId?: string;
    departmentLabel?: string;
    note?: string;
  },
) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(itemId, 'itemId');
  const size = await lockSize(client, requireUuid(input.sizeId, 'sizeId'));
  if (String(size.item_id) !== itemId) throw new TenantAccessError('NOT_FOUND', 'Size not found');
  let studentId: string | null = null;
  let staffAccountId: string | null = null;
  let classGroupId: string | null = null;
  let departmentLabel = '';
  if (input.returnedBy === 'student') {
    studentId = requireUuid(input.studentId ?? '', 'studentId');
  } else if (input.returnedBy === 'staff') {
    staffAccountId = requireUuid(input.staffAccountId ?? '', 'staffAccountId');
  } else if (input.classGroupId) {
    classGroupId = requireUuid(input.classGroupId, 'classGroupId');
    const cg = await client.query(`SELECT name FROM class_groups WHERE id = $1`, [classGroupId]);
    if (!cg.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Class not found');
    departmentLabel = String(cg.rows[0].name);
  } else if (input.departmentLabel?.trim()) {
    departmentLabel = input.departmentLabel.trim();
  }
  await client.query(`UPDATE store_item_sizes SET qty = qty + $2 WHERE id = $1`, [
    input.sizeId,
    input.qty,
  ]);
  await insertMovement(client, accountId, {
    itemId,
    sizeId: input.sizeId,
    kind: 'return',
    qty: input.qty,
    issuedToType: input.returnedBy,
    studentId,
    staffAccountId,
    classGroupId,
    departmentLabel,
    note: input.note,
  });
  await audit(client, accountId, 'store.return', 'store_item', itemId, String(input.qty));
  return getStoreItem(client, accountId, itemId);
}

export async function writeOffStoreStock(
  client: PoolClient,
  accountId: string,
  itemId: string,
  input: { sizeId: string; qty: number; reason: string },
) {
  await requireStoreCap(client, accountId, 'canWriteOff');
  requireUuid(itemId, 'itemId');
  const size = await lockSize(client, requireUuid(input.sizeId, 'sizeId'));
  if (String(size.item_id) !== itemId) throw new TenantAccessError('NOT_FOUND', 'Size not found');
  if (Number(size.qty) < input.qty) {
    throw new TenantAccessError('STORE_STOCK_SHORT', 'Not enough stock');
  }
  await client.query(`UPDATE store_item_sizes SET qty = qty - $2 WHERE id = $1`, [
    input.sizeId,
    input.qty,
  ]);
  await insertMovement(client, accountId, {
    itemId,
    sizeId: input.sizeId,
    kind: 'write_off',
    qty: -input.qty,
    reason: input.reason,
  });
  await audit(client, accountId, 'store.write_off', 'store_item', itemId, input.reason);
  return getStoreItem(client, accountId, itemId);
}

export async function searchStoreStudents(client: PoolClient, accountId: string, q: string) {
  await requireStoreCap(client, accountId, 'canOps');
  const query = q.trim().slice(0, 80);
  if (query.length < 1) return [];
  const like = `%${query.replace(/[%_]/g, '')}%`;
  const rows = await client.query(
    `SELECT sp.id, sp.given_name, sp.family_name, sp.admission_number
     FROM student_profiles sp
     WHERE sp.status = 'active'
       AND (sp.given_name ILIKE $1 OR sp.family_name ILIKE $1 OR COALESCE(sp.admission_number,'') ILIKE $1
            OR concat_ws(' ', sp.given_name, sp.family_name) ILIKE $1)
     ORDER BY sp.family_name, sp.given_name
     LIMIT 15`,
    [like],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: `${r.given_name} ${r.family_name}`.trim(),
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
  }));
}

export async function searchStoreStaff(client: PoolClient, accountId: string, q: string) {
  const caps = await storeCaps(client, accountId);
  if (!caps.canOps && !caps.canAssets) throw new TenantAccessError('STORE_FORBIDDEN', 'Not allowed');
  const query = q.trim().slice(0, 80);
  if (query.length < 1) return [];
  const like = `%${query.replace(/[%_]/g, '')}%`;
  const rows = await client.query(
    `SELECT a.id, a.display_name
     FROM school_accounts a
     JOIN staff_profiles s ON s.account_id = a.id
     WHERE a.status = 'active'
       AND (a.display_name ILIKE $1 OR s.given_name ILIKE $1 OR s.family_name ILIKE $1)
     ORDER BY a.display_name
     LIMIT 15`,
    [like],
  );
  return rows.rows.map((r) => ({ accountId: String(r.id), name: String(r.display_name) }));
}

export async function listStoreDepartments(client: PoolClient, accountId: string) {
  await requireStoreCap(client, accountId, 'canOps');
  const classes = await client.query(
    `SELECT id, name FROM class_groups ORDER BY name LIMIT 200`,
  );
  const depts = await client.query(
    `SELECT DISTINCT department AS name FROM staff_profiles
     WHERE department IS NOT NULL AND length(trim(department)) > 0
     ORDER BY 1 LIMIT 100`,
  );
  return {
    classes: classes.rows.map((r) => ({ id: String(r.id), name: String(r.name) })),
    departments: depts.rows.map((r) => String(r.name)),
  };
}

export async function startStockCount(client: PoolClient, accountId: string) {
  await requireStoreCap(client, accountId, 'canOps');
  const open = await client.query(
    `SELECT id FROM store_stock_counts WHERE status IN ('draft', 'submitted') LIMIT 1`,
  );
  if (open.rows[0]) {
    throw new TenantAccessError('STORE_COUNT_OPEN', 'Finish or approve the open stock count first');
  }
  const sizes = await client.query(
    `SELECT s.id, s.qty FROM store_item_sizes s
     JOIN store_items i ON i.id = s.item_id
     WHERE i.status = 'active'`,
  );
  if (sizes.rows.length === 0) {
    throw new TenantAccessError('STORE_COUNT_EMPTY', 'Add items to the store');
  }
  const id = newId();
  await client.query(`INSERT INTO store_stock_counts (id, created_by) VALUES ($1,$2)`, [id, accountId]);
  for (const s of sizes.rows) {
    await client.query(
      `INSERT INTO store_stock_count_lines (id, count_id, size_id, system_qty) VALUES ($1,$2,$3,$4)`,
      [newId(), id, s.id, Number(s.qty)],
    );
  }
  await audit(client, accountId, 'store.count.start', 'store_stock_count', id, 'draft');
  return getStockCount(client, accountId, id);
}

export async function listStockCounts(client: PoolClient, accountId: string) {
  await requireStoreCap(client, accountId, 'canRead');
  const rows = await client.query(
    `SELECT c.*, a.display_name AS created_name
     FROM store_stock_counts c
     JOIN school_accounts a ON a.id = c.created_by
     ORDER BY c.created_at DESC LIMIT 50`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    status: String(r.status),
    createdAt: new Date(String(r.created_at)).toISOString(),
    createdBy: String(r.created_name),
  }));
}

export async function getStockCount(client: PoolClient, accountId: string, countId: string) {
  await requireStoreCap(client, accountId, 'canRead');
  requireUuid(countId, 'countId');
  const head = await client.query(`SELECT * FROM store_stock_counts WHERE id = $1`, [countId]);
  if (!head.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Stock count not found');
  const lines = await client.query(
    `SELECT l.*, i.name AS item_name, c.name AS category_name, s.size_label, s.qty AS live_qty,
            s.last_counted_on, last_by.display_name AS last_counted_by
     FROM store_stock_count_lines l
     JOIN store_item_sizes s ON s.id = l.size_id
     JOIN store_items i ON i.id = s.item_id
     JOIN store_categories c ON c.id = i.category_id
     LEFT JOIN school_accounts last_by ON last_by.id = s.last_counted_by
     WHERE l.count_id = $1
     ORDER BY i.name, s.size_label`,
    [countId],
  );
  const h = head.rows[0];
  return {
    id: String(h.id),
    status: String(h.status),
    lines: lines.rows.map((l) => {
      const inStock = Number(l.system_qty);
      const physical = l.physical_qty == null ? null : Number(l.physical_qty);
      return {
        id: String(l.id),
        itemName: String(l.item_name),
        categoryName: String(l.category_name),
        sizeLabel: displaySize(String(l.size_label ?? '')),
        inStock,
        physicalQty: physical,
        difference: physical == null ? null : inStock - physical,
        lastCountDate: l.last_counted_on == null ? null : isoDate(l.last_counted_on),
        lastCountBy: l.last_counted_by == null ? null : String(l.last_counted_by),
        comment: String(l.comment ?? ''),
      };
    }),
  };
}

export async function patchStockCountLines(
  client: PoolClient,
  accountId: string,
  countId: string,
  lines: Array<{ lineId: string; physicalQty: number | null; comment?: string | undefined }>,
) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(countId, 'countId');
  const head = await client.query(`SELECT status FROM store_stock_counts WHERE id = $1`, [countId]);
  if (!head.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Stock count not found');
  if (String(head.rows[0].status) !== 'draft') {
    throw new TenantAccessError('STORE_COUNT_LOCKED', 'This stock count can no longer be edited');
  }
  for (const line of lines) {
    await client.query(
      `UPDATE store_stock_count_lines SET physical_qty = $3, comment = $4
       WHERE id = $1 AND count_id = $2`,
      [requireUuid(line.lineId, 'lineId'), countId, line.physicalQty, (line.comment ?? '').slice(0, 500)],
    );
  }
  return getStockCount(client, accountId, countId);
}

export async function submitStockCount(client: PoolClient, accountId: string, countId: string) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(countId, 'countId');
  const missing = await client.query(
    `SELECT 1 FROM store_stock_count_lines WHERE count_id = $1 AND physical_qty IS NULL LIMIT 1`,
    [countId],
  );
  if (missing.rows[0]) {
    throw new TenantAccessError('STORE_COUNT_INCOMPLETE', 'Enter a physical count for every line');
  }
  const res = await client.query(
    `UPDATE store_stock_counts
     SET status = 'submitted', submitted_by = $2, submitted_at = now()
     WHERE id = $1 AND status = 'draft'
     RETURNING id`,
    [countId, accountId],
  );
  if (!res.rows[0]) throw new TenantAccessError('STORE_COUNT_LOCKED', 'This stock count can no longer be submitted');
  await audit(client, accountId, 'store.count.submit', 'store_stock_count', countId, 'submitted');
  return getStockCount(client, accountId, countId);
}

export async function approveStockCount(client: PoolClient, accountId: string, countId: string) {
  await requireStoreCap(client, accountId, 'canApproveCount');
  requireUuid(countId, 'countId');
  const head = await client.query(`SELECT status FROM store_stock_counts WHERE id = $1`, [countId]);
  if (!head.rows[0] || String(head.rows[0].status) !== 'submitted') {
    throw new TenantAccessError('STORE_COUNT_NOT_READY', 'Only a submitted stock count can be approved');
  }
  const lines = await client.query(
    `SELECT l.*, s.item_id FROM store_stock_count_lines l
     JOIN store_item_sizes s ON s.id = l.size_id
     WHERE l.count_id = $1`,
    [countId],
  );
  for (const line of lines.rows) {
    const sizeRow = await client.query(`SELECT qty FROM store_item_sizes WHERE id = $1 FOR UPDATE`, [
      line.size_id,
    ]);
    const physical = Number(line.physical_qty ?? 0);
    const live = Number(sizeRow.rows[0]?.qty ?? 0);
    const delta = physical - live;
    await client.query(
      `UPDATE store_item_sizes
       SET qty = $2, last_counted_on = CURRENT_DATE, last_counted_by = $3
       WHERE id = $1`,
      [line.size_id, physical, accountId],
    );
    if (delta !== 0) {
      await insertMovement(client, accountId, {
        itemId: String(line.item_id),
        sizeId: String(line.size_id),
        kind: 'count_adjust',
        qty: delta,
        note: String(line.comment ?? ''),
      });
    }
  }
  await client.query(
    `UPDATE store_stock_counts
     SET status = 'approved', approved_by = $2, approved_at = now()
     WHERE id = $1`,
    [countId, accountId],
  );
  await audit(client, accountId, 'store.count.approve', 'store_stock_count', countId, 'approved');
  return getStockCount(client, accountId, countId);
}

export async function storeReports(
  client: PoolClient,
  accountId: string,
  input: { from?: string; to?: string },
) {
  await requireStoreCap(client, accountId, 'canRead');
  const from = input.from && ISO_DATE.test(input.from) ? input.from : isoDate(new Date());
  const to = input.to && ISO_DATE.test(input.to) ? input.to : isoDate(new Date());
  const stock = await client.query(
    `SELECT i.name, c.name AS category_name, s.size_label, s.qty, s.avg_cost_kobo,
            i.reorder_qty,
            (s.qty * s.avg_cost_kobo)::bigint AS value_kobo
     FROM store_item_sizes s
     JOIN store_items i ON i.id = s.item_id
     JOIN store_categories c ON c.id = i.category_id
     WHERE i.status = 'active'
     ORDER BY i.name, s.size_label`,
  );
  const lines = stock.rows.map((r) => ({
    item: `${r.name}${String(r.size_label ?? '').trim() ? ` · ${r.size_label}` : ''}`,
    categoryName: String(r.category_name),
    qty: Number(r.qty),
    avgCostKobo: Number(r.avg_cost_kobo ?? 0),
    valueKobo: Number(r.value_kobo ?? 0),
    reorderQty: Number(r.reorder_qty ?? 0),
  }));
  const valueKobo = lines.reduce((n, l) => n + l.valueKobo, 0);
  const low = lines.filter((l) => l.reorderQty > 0 && l.qty <= l.reorderQty).length;
  const sales = await client.query(
    `SELECT count(*)::int AS n, COALESCE(sum(abs(m.qty) * COALESCE(s.selling_price_kobo, i.selling_price_kobo, 0)),0)::bigint AS billed
     FROM store_movements m
     JOIN store_item_sizes s ON s.id = m.size_id
     JOIN store_items i ON i.id = m.item_id
     WHERE m.kind = 'sale' AND m.created_at::date BETWEEN $1::date AND $2::date`,
    [from, to],
  );
  const moves = await client.query(
    `SELECT m.*, i.name AS item_name, s.size_label, a.display_name AS actor,
            sp.given_name AS student_given, sp.family_name AS student_family,
            staff_a.display_name AS staff_name
     FROM store_movements m
     JOIN store_items i ON i.id = m.item_id
     JOIN store_item_sizes s ON s.id = m.size_id
     JOIN school_accounts a ON a.id = m.created_by
     LEFT JOIN student_profiles sp ON sp.id = m.student_id
     LEFT JOIN school_accounts staff_a ON staff_a.id = m.staff_account_id
     WHERE m.created_at::date BETWEEN $1::date AND $2::date
     ORDER BY m.created_at DESC LIMIT 200`,
    [from, to],
  );
  return {
    from,
    to,
    stock: {
      valueKobo,
      linesInStock: lines.length,
      linesRunningLow: low,
      lines,
    },
    sales: {
      sold: Number(sales.rows[0]?.n ?? 0),
      billedKobo: Number(sales.rows[0]?.billed ?? 0),
    },
    movements: moves.rows.map((m) => {
      const issuedToType = m.issued_to_type == null ? null : String(m.issued_to_type);
      let issuedToName = '';
      if (issuedToType === 'student') {
        issuedToName = `${m.student_given ?? ''} ${m.student_family ?? ''}`.trim();
      } else if (issuedToType === 'staff') {
        issuedToName = String(m.staff_name ?? '');
      } else if (issuedToType === 'department') {
        issuedToName = String(m.department_label ?? '');
      }
      return {
        id: String(m.id),
        itemId: String(m.item_id),
        kind: String(m.kind),
        itemName: String(m.item_name),
        sizeLabel: displaySize(String(m.size_label ?? '')),
        qty: Number(m.qty),
        actor: String(m.actor),
        createdAt: new Date(String(m.created_at)).toISOString(),
        supplier: String(m.supplier ?? ''),
        deliveryNote: String(m.delivery_note ?? ''),
        note: String(m.note ?? ''),
        issuedToType,
        issuedToName,
      };
    }),
  };
}

export async function exportStoreStock(client: PoolClient, accountId: string) {
  const report = await storeReports(client, accountId, {});
  return excelSpreadsheet(
    'Stock on hand',
    ['Item', 'Category', 'In stock', 'Average cost (kobo)', 'Value (kobo)'],
    report.stock.lines.map((l) => [
      l.item,
      l.categoryName,
      String(l.qty),
      String(l.avgCostKobo),
      String(l.valueKobo),
    ]),
  );
}

export async function exportStoreMovements(
  client: PoolClient,
  accountId: string,
  input: { from?: string; to?: string },
) {
  const report = await storeReports(client, accountId, input);
  return excelSpreadsheet(
    'Movements',
    ['When', 'Kind', 'Item', 'Size', 'Qty', 'By'],
    report.movements.map((m) => [m.createdAt, m.kind, m.itemName, m.sizeLabel, String(m.qty), m.actor]),
  );
}

export async function listStorePriceList(client: PoolClient, accountId: string) {
  const caps = await requireStoreCap(client, accountId, 'canPriceList');
  const settings = await client.query(`SELECT parent_price_list FROM store_settings WHERE id = 1`);
  const on = Boolean(settings.rows[0]?.parent_price_list);
  if ((caps.parent || caps.student) && !caps.admin && !caps.storekeeper && !on) {
    return { enabled: false, items: [] as Array<Record<string, unknown>> };
  }
  const rows = await client.query(
    `SELECT i.name, c.name AS category_name, s.size_label,
            COALESCE(s.selling_price_kobo, i.selling_price_kobo) AS price, s.qty
     FROM store_item_sizes s
     JOIN store_items i ON i.id = s.item_id
     JOIN store_categories c ON c.id = i.category_id
     WHERE i.status = 'active'
       AND COALESCE(s.selling_price_kobo, i.selling_price_kobo) IS NOT NULL
       AND COALESCE(s.selling_price_kobo, i.selling_price_kobo) > 0
     ORDER BY c.name, i.name, s.size_label`,
  );
  return {
    enabled: on || caps.canRead,
    items: rows.rows.map((r) => ({
      name: String(r.name),
      categoryName: String(r.category_name ?? 'Other'),
      size: displaySize(String(r.size_label ?? '')),
      sellingPriceKobo: Number(r.price),
      available: Number(r.qty) > 0,
    })),
  };
}

export async function listStoreAssets(
  client: PoolClient,
  accountId: string,
  input: { q?: string; categoryId?: string; status?: string },
) {
  await requireStoreCap(client, accountId, 'canAssets');
  const params: unknown[] = [];
  const clauses: string[] = [];
  if (input.q && input.q.trim()) {
    params.push(`%${input.q.trim().slice(0, 80).replace(/[%_]/g, '')}%`);
    clauses.push(
      `(a.tag_number ILIKE $${params.length} OR a.description ILIKE $${params.length} OR a.location ILIKE $${params.length} OR a.serial_number ILIKE $${params.length})`,
    );
  }
  if (input.categoryId) {
    params.push(requireUuid(input.categoryId, 'categoryId'));
    clauses.push(`a.category_id = $${params.length}`);
  }
  if (input.status && input.status !== 'active') {
    params.push(input.status);
    clauses.push(`a.status = $${params.length}`);
  } else {
    clauses.push(`a.status <> 'disposed'`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await client.query(
    `SELECT a.*, c.name AS category_name, st.display_name AS staff_name
     FROM store_assets a
     JOIN store_categories c ON c.id = a.category_id
     LEFT JOIN school_accounts st ON st.id = a.staff_account_id
     ${where}
     ORDER BY a.tag_number`,
    params,
  );
  return rows.rows.map((r) => mapAsset(r));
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

export async function createStoreAsset(
  client: PoolClient,
  accountId: string,
  input: {
    tagNumber: string;
    categoryId: string;
    description: string;
    location?: string;
    custodianType: 'none' | 'staff' | 'department';
    staffAccountId?: string;
    departmentLabel?: string;
    condition: 'new' | 'good' | 'fair' | 'poor' | 'broken';
    status: 'in_use' | 'in_store' | 'under_repair';
    boughtOn?: string;
    costKobo?: number;
    serialNumber?: string;
    supplier?: string;
  },
) {
  await requireStoreCap(client, accountId, 'canAssets');
  const categoryId = requireUuid(input.categoryId, 'categoryId');
  const cat = await client.query(`SELECT id FROM store_categories WHERE id = $1 AND kind = 'asset'`, [
    categoryId,
  ]);
  if (!cat.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Category not found');
  if (input.custodianType === 'staff' && !input.staffAccountId) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Pick a staff member');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO store_assets (
         id, tag_number, category_id, description, location, custodian_type, staff_account_id,
         department_label, condition, status, bought_on, cost_kobo, serial_number, supplier, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        id,
        input.tagNumber.trim(),
        categoryId,
        input.description.trim(),
        (input.location ?? '').trim(),
        input.custodianType,
        input.custodianType === 'staff' ? requireUuid(input.staffAccountId ?? '', 'staffAccountId') : null,
        input.custodianType === 'department' ? (input.departmentLabel ?? '').trim() : '',
        input.condition,
        input.status,
        input.boughtOn ?? null,
        input.costKobo ?? null,
        (input.serialNumber ?? '').trim(),
        (input.supplier ?? '').trim(),
        accountId,
      ],
    );
  } catch (err) {
    const pg = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (pg === '23505') throw new TenantAccessError('STORE_TAG_IN_USE', 'That tag number is already used');
    throw err;
  }
  await addAssetEvent(client, id, accountId, 'register', input.tagNumber.trim());
  if (input.custodianType !== 'none') {
    await addAssetEvent(
      client,
      id,
      accountId,
      'allocate',
      input.custodianType === 'staff' ? 'staff' : `department ${(input.departmentLabel ?? '').trim()}`,
    );
  }
  await audit(client, accountId, 'store.asset.create', 'store_asset', id, input.tagNumber.trim());
  const rows = await listStoreAssets(client, accountId, {});
  return rows.find((a) => a.id === id) ?? rows[0];
}

export async function listStoreLocations(client: PoolClient, accountId: string) {
  await requireStoreCap(client, accountId, 'canRead');
  const rows = await client.query(
    `SELECT id, name, code, active FROM store_locations ORDER BY lower(name)`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    code: String(r.code),
    active: Boolean(r.active),
  }));
}

export async function createStoreLocation(
  client: PoolClient,
  accountId: string,
  input: { name: string; code: string },
) {
  await requireStoreCap(client, accountId, 'canOps');
  const name = input.name.trim();
  const code = input.code.trim().toUpperCase();
  if (!name || !code) throw new TenantAccessError('VALIDATION_ERROR', 'Name and code are required');
  const id = newId();
  try {
    await client.query(
      `INSERT INTO store_locations (id, name, code, created_by) VALUES ($1,$2,$3,$4)`,
      [id, name.slice(0, 160), code.slice(0, 20), accountId],
    );
  } catch (err) {
    const pg = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (pg === '23505') throw new TenantAccessError('STORE_LOCATION_EXISTS', 'That location code is already used');
    throw err;
  }
  await audit(client, accountId, 'store.location.create', 'store_location', id, name);
  return { id, name, code, active: true };
}

function mapRequisition(r: Record<string, unknown>, lines: Array<Record<string, unknown>>) {
  return {
    id: String(r.id),
    status: String(r.status),
    requestedFor: String(r.requested_for),
    staffAccountId: r.staff_account_id == null ? null : String(r.staff_account_id),
    classGroupId: r.class_group_id == null ? null : String(r.class_group_id),
    departmentLabel: String(r.department_label ?? ''),
    locationId: r.location_id == null ? null : String(r.location_id),
    note: String(r.note ?? ''),
    createdAt: new Date(String(r.created_at)).toISOString(),
    lines: lines.map((l) => ({
      id: String(l.id),
      itemId: String(l.item_id),
      sizeId: String(l.size_id),
      qty: Number(l.qty),
      itemName: String(l.item_name ?? ''),
      sizeLabel: displaySize(String(l.size_label ?? '')),
    })),
  };
}

export async function listStoreRequisitions(client: PoolClient, accountId: string) {
  await requireStoreCap(client, accountId, 'canRead');
  const headers = await client.query(
    `SELECT * FROM store_requisitions ORDER BY created_at DESC LIMIT 200`,
  );
  const ids = headers.rows.map((r) => String(r.id));
  const lines =
    ids.length === 0
      ? { rows: [] as Record<string, unknown>[] }
      : await client.query(
          `SELECT l.*, i.name AS item_name, s.size_label
             FROM store_requisition_lines l
             JOIN store_items i ON i.id = l.item_id
             JOIN store_item_sizes s ON s.id = l.size_id
            WHERE l.requisition_id = ANY($1::uuid[])
            ORDER BY i.name`,
          [ids],
        );
  return headers.rows.map((r) =>
    mapRequisition(
      r as Record<string, unknown>,
      lines.rows.filter((l) => String(l.requisition_id) === String(r.id)),
    ),
  );
}

export async function createStoreRequisition(
  client: PoolClient,
  accountId: string,
  input: {
    requestedFor: 'staff' | 'class' | 'department';
    staffAccountId?: string;
    classGroupId?: string;
    departmentLabel?: string;
    locationId?: string;
    note?: string;
    lines: Array<{ itemId: string; sizeId: string; qty: number }>;
  },
) {
  await requireStoreCap(client, accountId, 'canOps');
  if (!input.lines.length) throw new TenantAccessError('VALIDATION_ERROR', 'Add at least one line');
  let staffAccountId: string | null = null;
  let classGroupId: string | null = null;
  let departmentLabel = (input.departmentLabel ?? '').trim();
  if (input.requestedFor === 'staff') {
    staffAccountId = requireUuid(input.staffAccountId ?? '', 'staffAccountId');
  } else if (input.requestedFor === 'class') {
    classGroupId = requireUuid(input.classGroupId ?? '', 'classGroupId');
    const cg = await client.query(`SELECT name FROM class_groups WHERE id = $1`, [classGroupId]);
    if (!cg.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Class not found');
    departmentLabel = String(cg.rows[0].name);
  } else if (!departmentLabel) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Department is required');
  }
  const locationId = input.locationId ? requireUuid(input.locationId, 'locationId') : null;
  const id = newId();
  await client.query(
    `INSERT INTO store_requisitions (
       id, status, requested_for, staff_account_id, class_group_id, department_label,
       location_id, note, created_by
     ) VALUES ($1,'submitted',$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      input.requestedFor,
      staffAccountId,
      classGroupId,
      departmentLabel.slice(0, 160),
      locationId,
      (input.note ?? '').trim().slice(0, 500),
      accountId,
    ],
  );
  for (const line of input.lines) {
    requireUuid(line.itemId, 'itemId');
    requireUuid(line.sizeId, 'sizeId');
    await client.query(
      `INSERT INTO store_requisition_lines (id, requisition_id, item_id, size_id, qty)
       VALUES ($1,$2,$3,$4,$5)`,
      [newId(), id, line.itemId, line.sizeId, line.qty],
    );
  }
  await audit(client, accountId, 'store.requisition.create', 'store_requisition', id, input.requestedFor);
  const listed = await listStoreRequisitions(client, accountId);
  return listed.find((r) => r.id === id) ?? { id, status: 'submitted' };
}

export async function denyStoreRequisition(client: PoolClient, accountId: string, requisitionId: string) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(requisitionId, 'requisitionId');
  const row = await client.query(
    `UPDATE store_requisitions SET status = 'denied'
      WHERE id = $1 AND status = 'submitted'
      RETURNING id`,
    [requisitionId],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Open requisition not found');
  await audit(client, accountId, 'store.requisition.deny', 'store_requisition', requisitionId, 'denied');
  return { id: requisitionId, status: 'denied' as const };
}

export async function packStoreRequisition(client: PoolClient, accountId: string, requisitionId: string) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(requisitionId, 'requisitionId');
  const header = await client.query(`SELECT * FROM store_requisitions WHERE id = $1 FOR UPDATE`, [
    requisitionId,
  ]);
  if (!header.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Requisition not found');
  if (String(header.rows[0].status) !== 'submitted') {
    throw new TenantAccessError('REQUISITION_NOT_OPEN', 'That requisition is not waiting to pack');
  }
  const lines = await client.query(
    `SELECT * FROM store_requisition_lines WHERE requisition_id = $1`,
    [requisitionId],
  );
  const h = header.rows[0] as Record<string, unknown>;
  const issuedTo =
    String(h.requested_for) === 'staff' ? 'staff' : 'department';
  for (const line of lines.rows) {
    await issueStoreStock(client, accountId, String(line.item_id), {
      sizeId: String(line.size_id),
      qty: Number(line.qty),
      issuedTo,
      ...(h.staff_account_id ? { staffAccountId: String(h.staff_account_id) } : {}),
      ...(h.class_group_id ? { classGroupId: String(h.class_group_id) } : {}),
      ...(String(h.department_label ?? '') ? { departmentLabel: String(h.department_label) } : {}),
      ...(h.location_id ? { locationId: String(h.location_id) } : {}),
      requisitionId,
      note: 'Packed requisition',
    });
  }
  await client.query(
    `UPDATE store_requisitions SET status = 'packed', packed_at = now(), packed_by = $2 WHERE id = $1`,
    [requisitionId, accountId],
  );
  await audit(client, accountId, 'store.requisition.pack', 'store_requisition', requisitionId, 'packed');
  const listed = await listStoreRequisitions(client, accountId);
  return listed.find((r) => r.id === requisitionId);
}

export async function listStorePacks(client: PoolClient, accountId: string) {
  await requireStoreCap(client, accountId, 'canRead');
  const packs = await client.query(`SELECT * FROM store_packs WHERE active = true ORDER BY lower(name)`);
  const ids = packs.rows.map((r) => String(r.id));
  const lines =
    ids.length === 0
      ? { rows: [] as Record<string, unknown>[] }
      : await client.query(
          `SELECT l.*, i.name AS item_name, s.size_label
             FROM store_pack_lines l
             JOIN store_items i ON i.id = l.item_id
             JOIN store_item_sizes s ON s.id = l.size_id
            WHERE l.pack_id = ANY($1::uuid[])
            ORDER BY i.name`,
          [ids],
        );
  return packs.rows.map((p) => ({
    id: String(p.id),
    name: String(p.name),
    lines: lines.rows
      .filter((l) => String(l.pack_id) === String(p.id))
      .map((l) => ({
        id: String(l.id),
        itemId: String(l.item_id),
        sizeId: String(l.size_id),
        qty: Number(l.qty),
        itemName: String(l.item_name ?? ''),
        sizeLabel: displaySize(String(l.size_label ?? '')),
      })),
  }));
}

export async function createStorePack(
  client: PoolClient,
  accountId: string,
  input: { name: string; lines: Array<{ itemId: string; sizeId: string; qty: number }> },
) {
  await requireStoreCap(client, accountId, 'canOps');
  const name = input.name.trim();
  if (!name) throw new TenantAccessError('VALIDATION_ERROR', 'Pack name is required');
  if (!input.lines.length) throw new TenantAccessError('VALIDATION_ERROR', 'Add at least one line');
  const id = newId();
  try {
    await client.query(`INSERT INTO store_packs (id, name, created_by) VALUES ($1,$2,$3)`, [
      id,
      name.slice(0, 160),
      accountId,
    ]);
  } catch (err) {
    const pg = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (pg === '23505') throw new TenantAccessError('STORE_PACK_EXISTS', 'A pack with that name already exists');
    throw err;
  }
  for (const line of input.lines) {
    await client.query(
      `INSERT INTO store_pack_lines (id, pack_id, item_id, size_id, qty) VALUES ($1,$2,$3,$4,$5)`,
      [newId(), id, requireUuid(line.itemId, 'itemId'), requireUuid(line.sizeId, 'sizeId'), line.qty],
    );
  }
  await audit(client, accountId, 'store.pack.create', 'store_pack', id, name);
  const listed = await listStorePacks(client, accountId);
  return listed.find((p) => p.id === id);
}

export async function issueStorePack(
  client: PoolClient,
  accountId: string,
  packId: string,
  input: { studentId: string; locationId?: string },
) {
  await requireStoreCap(client, accountId, 'canOps');
  requireUuid(packId, 'packId');
  const studentId = requireUuid(input.studentId, 'studentId');
  const pack = await client.query(`SELECT id, name FROM store_packs WHERE id = $1 AND active = true`, [packId]);
  if (!pack.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Pack not found');
  const lines = await client.query(`SELECT * FROM store_pack_lines WHERE pack_id = $1`, [packId]);
  for (const line of lines.rows) {
    await issueStoreStock(client, accountId, String(line.item_id), {
      sizeId: String(line.size_id),
      qty: Number(line.qty),
      issuedTo: 'student',
      studentId,
      packId,
      ...(input.locationId ? { locationId: requireUuid(input.locationId, 'locationId') } : {}),
      note: `Uniform pack ${String(pack.rows[0].name)}`,
    });
  }
  await audit(client, accountId, 'store.pack.issue', 'store_pack', packId, studentId);
  return listStorePacks(client, accountId);
}

export async function exportStoreAssets(client: PoolClient, accountId: string) {
  const assets = await listStoreAssets(client, accountId, {});
  return excelSpreadsheet(
    'Assets',
    ['Tag', 'What it is', 'Category', 'Where', 'Who', 'Condition', 'Status'],
    assets.map((a) => [
      a.tagNumber,
      a.description,
      a.categoryName,
      a.location,
      a.custodianType === 'staff' ? a.staffName ?? '' : a.custodianType === 'department' ? a.departmentLabel : 'No one',
      a.condition,
      a.status,
    ]),
  );
}
