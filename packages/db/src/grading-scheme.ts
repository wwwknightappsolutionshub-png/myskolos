import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

export type GradingSchemeStatus = 'draft' | 'active' | 'archived';

export interface GradingComponent {
  id: string;
  key: string;
  label: string;
  weight: number;
  sequenceNo: number;
}

export interface GradingScheme {
  id: string;
  name: string;
  status: GradingSchemeStatus;
  isCurrent: boolean;
  components: GradingComponent[];
  weightsTotal: number;
}

export const DEFAULT_GRADING_COMPONENTS: ReadonlyArray<{
  key: string;
  label: string;
  weight: number;
  sequenceNo: number;
}> = [
  { key: 'ca1', label: 'First CA', weight: 20, sequenceNo: 1 },
  { key: 'ca2', label: 'Second CA', weight: 20, sequenceNo: 2 },
  { key: 'exam', label: 'Exam', weight: 60, sequenceNo: 3 },
];

export type GradingComponentInput = {
  key: string;
  label: string;
  weight: number;
  sequenceNo?: number;
};

/** Pure validation — weights must total exactly 100. */
export function validateGradingComponents(components: readonly GradingComponentInput[]): {
  ok: true;
  total: number;
  normalized: Array<{ key: string; label: string; weight: number; sequenceNo: number }>;
} | {
  ok: false;
  code: string;
  message: string;
  total: number;
} {
  if (components.length < 1) {
    return { ok: false, code: 'GRADING_EMPTY', message: 'Add at least one component.', total: 0 };
  }
  if (components.length > 20) {
    return {
      ok: false,
      code: 'GRADING_TOO_MANY',
      message: 'At most 20 components allowed.',
      total: 0,
    };
  }

  const normalized: Array<{ key: string; label: string; weight: number; sequenceNo: number }> = [];
  const keys = new Set<string>();
  let total = 0;

  for (let i = 0; i < components.length; i += 1) {
    const raw = components[i]!;
    const key = raw.key.trim().toLowerCase().replace(/\s+/g, '_');
    const label = raw.label.trim();
    const weight = Number(raw.weight);
    const sequenceNo =
      raw.sequenceNo !== undefined && Number.isInteger(raw.sequenceNo) && raw.sequenceNo > 0
        ? raw.sequenceNo
        : i + 1;

    if (!key || key.length > 32 || !/^[a-z][a-z0-9_]*$/.test(key)) {
      return {
        ok: false,
        code: 'GRADING_KEY_INVALID',
        message: `Component key “${raw.key}” must be a short code (e.g. ca1, exam).`,
        total: 0,
      };
    }
    if (keys.has(key)) {
      return {
        ok: false,
        code: 'GRADING_KEY_DUPLICATE',
        message: `Duplicate component key “${key}”.`,
        total: 0,
      };
    }
    keys.add(key);
    if (!label || label.length > 80) {
      return {
        ok: false,
        code: 'GRADING_LABEL_INVALID',
        message: 'Each component needs a label (max 80).',
        total: 0,
      };
    }
    if (!Number.isFinite(weight) || weight < 0 || weight > 100) {
      return {
        ok: false,
        code: 'GRADING_WEIGHT_INVALID',
        message: 'Weights must be numbers from 0 to 100.',
        total: 0,
      };
    }
    // Allow one decimal place in storage; reject finer noise.
    const rounded = Math.round(weight * 100) / 100;
    total += rounded;
    normalized.push({ key, label, weight: rounded, sequenceNo });
  }

  total = Math.round(total * 100) / 100;
  if (total !== 100) {
    return {
      ok: false,
      code: 'GRADING_WEIGHT_TOTAL',
      message: `Weights must total exactly 100 (currently ${total}).`,
      total,
    };
  }

  normalized.sort((a, b) => a.sequenceNo - b.sequenceNo || a.key.localeCompare(b.key));
  return { ok: true, total, normalized };
}

async function loadScheme(
  client: PoolClient,
  schemeId: string,
): Promise<GradingScheme | null> {
  const scheme = await client.query(
    `SELECT id, name, status, is_current FROM grading_schemes WHERE id = $1`,
    [schemeId],
  );
  const row = scheme.rows[0];
  if (!row) return null;
  const comps = await client.query(
    `SELECT id, component_key, label, weight, sequence_no
     FROM grading_components
     WHERE grading_scheme_id = $1
     ORDER BY sequence_no ASC, lower(component_key) ASC`,
    [schemeId],
  );
  const components: GradingComponent[] = comps.rows.map((r) => ({
    id: String(r.id),
    key: String(r.component_key),
    label: String(r.label),
    weight: Number(r.weight),
    sequenceNo: Number(r.sequence_no),
  }));
  const weightsTotal = Math.round(components.reduce((s, c) => s + c.weight, 0) * 100) / 100;
  return {
    id: String(row.id),
    name: String(row.name),
    status: row.status as GradingSchemeStatus,
    isCurrent: Boolean(row.is_current),
    components,
    weightsTotal,
  };
}

export async function getCurrentGradingScheme(
  client: PoolClient,
): Promise<GradingScheme | null> {
  const found = await client.query(
    `SELECT id FROM grading_schemes WHERE is_current = true LIMIT 1`,
  );
  if (!found.rows[0]) return null;
  return loadScheme(client, String(found.rows[0].id));
}

/**
 * Ensure a current school grading scheme exists (default CA1/CA2/Exam 20/20/60).
 * Does not overwrite an existing current scheme.
 */
export async function ensureDefaultGradingScheme(
  client: PoolClient,
  createdByAccountId?: string | null,
): Promise<GradingScheme> {
  const existing = await getCurrentGradingScheme(client);
  if (existing) return existing;

  const id = newId();
  await client.query('BEGIN');
  try {
    await client.query(
      `INSERT INTO grading_schemes (id, name, status, is_current, created_by)
       VALUES ($1, $2, 'active', true, $3)`,
      [id, 'School default', createdByAccountId ?? null],
    );
    for (const c of DEFAULT_GRADING_COMPONENTS) {
      await client.query(
        `INSERT INTO grading_components
           (id, grading_scheme_id, component_key, label, weight, sequence_no)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [newId(), id, c.key, c.label, c.weight, c.sequenceNo],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    const raced = await getCurrentGradingScheme(client);
    if (raced) return raced;
    throw err;
  }
  const loaded = await loadScheme(client, id);
  if (!loaded) throw new TenantAccessError('GRADING_INVALID', 'Default scheme create failed');
  return loaded;
}

/** Replace components on the current scheme. Weights must total 100. */
export async function saveCurrentGradingScheme(
  client: PoolClient,
  accountId: string,
  input: { name?: string; components: GradingComponentInput[] },
): Promise<GradingScheme> {
  const validated = validateGradingComponents(input.components);
  if (!validated.ok) {
    throw new TenantAccessError(validated.code, validated.message);
  }

  let scheme = await getCurrentGradingScheme(client);
  if (!scheme) {
    scheme = await ensureDefaultGradingScheme(client, accountId);
  }

  const name =
    input.name !== undefined ? input.name.trim() : scheme.name;
  if (!name || name.length > 100) {
    throw new TenantAccessError('GRADING_NAME_INVALID', 'Scheme name required (max 100)');
  }

  await client.query('BEGIN');
  try {
    await client.query(
      `UPDATE grading_schemes
       SET name = $2, status = 'active', is_current = true, updated_at = now()
       WHERE id = $1`,
      [scheme.id, name],
    );
    await client.query(`DELETE FROM grading_components WHERE grading_scheme_id = $1`, [
      scheme.id,
    ]);
    for (const c of validated.normalized) {
      await client.query(
        `INSERT INTO grading_components
           (id, grading_scheme_id, component_key, label, weight, sequence_no)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [newId(), scheme.id, c.key, c.label, c.weight, c.sequenceNo],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('GRADING_SAVE_FAILED', 'Could not save grading scheme');
  }

  const loaded = await loadScheme(client, scheme.id);
  if (!loaded) throw new TenantAccessError('GRADING_NOT_FOUND', 'Scheme not found after save');
  return loaded;
}
