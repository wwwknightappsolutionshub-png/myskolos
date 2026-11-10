import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

export type GradeBoundarySetStatus = 'draft' | 'active' | 'archived';

export interface GradeBand {
  id: string;
  gradeLabel: string;
  minScore: number;
  maxScore: number;
  remark: string;
  sequenceNo: number;
}

export interface GradeBoundarySet {
  id: string;
  name: string;
  status: GradeBoundarySetStatus;
  isCurrent: boolean;
  bands: GradeBand[];
  coversZeroToHundred: boolean;
}

/** Common WAEC nine-point presentation (engineering default; not official policy). */
export const DEFAULT_WAEC_GRADE_BANDS: ReadonlyArray<{
  gradeLabel: string;
  minScore: number;
  maxScore: number;
  remark: string;
  sequenceNo: number;
}> = [
  { gradeLabel: 'A1', minScore: 75, maxScore: 100, remark: 'Excellent', sequenceNo: 1 },
  { gradeLabel: 'B2', minScore: 70, maxScore: 74, remark: 'Very Good', sequenceNo: 2 },
  { gradeLabel: 'B3', minScore: 65, maxScore: 69, remark: 'Good', sequenceNo: 3 },
  { gradeLabel: 'C4', minScore: 60, maxScore: 64, remark: 'Credit', sequenceNo: 4 },
  { gradeLabel: 'C5', minScore: 55, maxScore: 59, remark: 'Credit', sequenceNo: 5 },
  { gradeLabel: 'C6', minScore: 50, maxScore: 54, remark: 'Credit', sequenceNo: 6 },
  { gradeLabel: 'D7', minScore: 45, maxScore: 49, remark: 'Pass', sequenceNo: 7 },
  { gradeLabel: 'E8', minScore: 40, maxScore: 44, remark: 'Pass', sequenceNo: 8 },
  { gradeLabel: 'F9', minScore: 0, maxScore: 39, remark: 'Fail', sequenceNo: 9 },
];

export type GradeBandInput = {
  gradeLabel: string;
  minScore: number;
  maxScore: number;
  remark?: string;
  sequenceNo?: number;
};

/**
 * Bands must cover integer scores 0–100 with no gaps or overlaps
 * (inclusive ranges; next.min === prev.max + 1 when sorted by min).
 */
export function validateGradeBands(bands: readonly GradeBandInput[]): {
  ok: true;
  coversZeroToHundred: true;
  normalized: Array<{
    gradeLabel: string;
    minScore: number;
    maxScore: number;
    remark: string;
    sequenceNo: number;
  }>;
} | {
  ok: false;
  code: string;
  message: string;
  coversZeroToHundred: boolean;
} {
  if (bands.length < 1) {
    return {
      ok: false,
      code: 'GRADE_BANDS_EMPTY',
      message: 'Add at least one grade band.',
      coversZeroToHundred: false,
    };
  }
  if (bands.length > 30) {
    return {
      ok: false,
      code: 'GRADE_BANDS_TOO_MANY',
      message: 'At most 30 grade bands allowed.',
      coversZeroToHundred: false,
    };
  }

  const normalized: Array<{
    gradeLabel: string;
    minScore: number;
    maxScore: number;
    remark: string;
    sequenceNo: number;
  }> = [];
  const labels = new Set<string>();

  for (let i = 0; i < bands.length; i += 1) {
    const raw = bands[i]!;
    const gradeLabel = raw.gradeLabel.trim().toUpperCase();
    const remark = (raw.remark ?? '').trim();
    const minScore = Number(raw.minScore);
    const maxScore = Number(raw.maxScore);
    const sequenceNo =
      raw.sequenceNo !== undefined && Number.isInteger(raw.sequenceNo) && raw.sequenceNo > 0
        ? raw.sequenceNo
        : i + 1;

    if (!gradeLabel || gradeLabel.length > 16) {
      return {
        ok: false,
        code: 'GRADE_LABEL_INVALID',
        message: 'Each band needs a grade label (max 16), e.g. A1.',
        coversZeroToHundred: false,
      };
    }
    if (labels.has(gradeLabel)) {
      return {
        ok: false,
        code: 'GRADE_LABEL_DUPLICATE',
        message: `Duplicate grade label “${gradeLabel}”.`,
        coversZeroToHundred: false,
      };
    }
    labels.add(gradeLabel);
    if (remark.length > 80) {
      return {
        ok: false,
        code: 'GRADE_REMARK_INVALID',
        message: 'Remarks must be at most 80 characters.',
        coversZeroToHundred: false,
      };
    }
    if (
      !Number.isInteger(minScore) ||
      !Number.isInteger(maxScore) ||
      minScore < 0 ||
      maxScore > 100 ||
      minScore > maxScore
    ) {
      return {
        ok: false,
        code: 'GRADE_SCORE_INVALID',
        message: 'Min/max must be whole numbers from 0 to 100 with min ≤ max.',
        coversZeroToHundred: false,
      };
    }
    normalized.push({ gradeLabel, minScore, maxScore, remark, sequenceNo });
  }

  const byMin = [...normalized].sort(
    (a, b) => a.minScore - b.minScore || a.maxScore - b.maxScore,
  );
  if (byMin[0]!.minScore !== 0) {
    return {
      ok: false,
      code: 'GRADE_BANDS_GAP',
      message: 'Bands must start at 0.',
      coversZeroToHundred: false,
    };
  }
  if (byMin[byMin.length - 1]!.maxScore !== 100) {
    return {
      ok: false,
      code: 'GRADE_BANDS_GAP',
      message: 'Bands must end at 100.',
      coversZeroToHundred: false,
    };
  }
  for (let i = 1; i < byMin.length; i += 1) {
    const prev = byMin[i - 1]!;
    const cur = byMin[i]!;
    if (cur.minScore <= prev.maxScore) {
      return {
        ok: false,
        code: 'GRADE_BANDS_OVERLAP',
        message: `Bands overlap around ${cur.minScore}–${prev.maxScore}.`,
        coversZeroToHundred: false,
      };
    }
    if (cur.minScore !== prev.maxScore + 1) {
      return {
        ok: false,
        code: 'GRADE_BANDS_GAP',
        message: `Gap between ${prev.maxScore} and ${cur.minScore}.`,
        coversZeroToHundred: false,
      };
    }
  }

  return { ok: true, coversZeroToHundred: true, normalized };
}

async function loadSet(
  client: PoolClient,
  setId: string,
): Promise<GradeBoundarySet | null> {
  const set = await client.query(
    `SELECT id, name, status, is_current FROM grade_boundary_sets WHERE id = $1`,
    [setId],
  );
  const row = set.rows[0];
  if (!row) return null;
  const bandsRes = await client.query(
    `SELECT id, grade_label, min_score, max_score, remark, sequence_no
     FROM grade_bands
     WHERE grade_boundary_set_id = $1
     ORDER BY sequence_no ASC, min_score DESC`,
    [setId],
  );
  const bands: GradeBand[] = bandsRes.rows.map((r) => ({
    id: String(r.id),
    gradeLabel: String(r.grade_label),
    minScore: Number(r.min_score),
    maxScore: Number(r.max_score),
    remark: String(r.remark ?? ''),
    sequenceNo: Number(r.sequence_no),
  }));
  const validated = validateGradeBands(
    bands.map((b) => ({
      gradeLabel: b.gradeLabel,
      minScore: b.minScore,
      maxScore: b.maxScore,
      remark: b.remark,
      sequenceNo: b.sequenceNo,
    })),
  );
  return {
    id: String(row.id),
    name: String(row.name),
    status: row.status as GradeBoundarySetStatus,
    isCurrent: Boolean(row.is_current),
    bands,
    coversZeroToHundred: validated.ok,
  };
}

export async function getCurrentGradeBoundarySet(
  client: PoolClient,
): Promise<GradeBoundarySet | null> {
  const found = await client.query(
    `SELECT id FROM grade_boundary_sets WHERE is_current = true LIMIT 1`,
  );
  if (!found.rows[0]) return null;
  return loadSet(client, String(found.rows[0].id));
}

/**
 * Ensure a current grade boundary set exists (default WAEC nine-point bands).
 * Does not overwrite an existing current set.
 */
export async function ensureDefaultGradeBoundarySet(
  client: PoolClient,
  createdByAccountId?: string | null,
): Promise<GradeBoundarySet> {
  const existing = await getCurrentGradeBoundarySet(client);
  if (existing) return existing;

  const id = newId();
  await client.query('BEGIN');
  try {
    await client.query(
      `INSERT INTO grade_boundary_sets (id, name, status, is_current, created_by)
       VALUES ($1, $2, 'active', true, $3)`,
      [id, 'WAEC nine-point (school default)', createdByAccountId ?? null],
    );
    for (const b of DEFAULT_WAEC_GRADE_BANDS) {
      await client.query(
        `INSERT INTO grade_bands
           (id, grade_boundary_set_id, grade_label, min_score, max_score, remark, sequence_no)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [newId(), id, b.gradeLabel, b.minScore, b.maxScore, b.remark, b.sequenceNo],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    const raced = await getCurrentGradeBoundarySet(client);
    if (raced) return raced;
    throw err;
  }
  const loaded = await loadSet(client, id);
  if (!loaded) {
    throw new TenantAccessError('GRADE_BOUNDARIES_INVALID', 'Default boundaries create failed');
  }
  return loaded;
}

/** Replace bands on the current set. Must tile 0–100 with no gaps/overlaps. */
export async function saveCurrentGradeBoundarySet(
  client: PoolClient,
  accountId: string,
  input: { name?: string; bands: GradeBandInput[] },
): Promise<GradeBoundarySet> {
  const validated = validateGradeBands(input.bands);
  if (!validated.ok) {
    throw new TenantAccessError(validated.code, validated.message);
  }

  let set = await getCurrentGradeBoundarySet(client);
  if (!set) {
    set = await ensureDefaultGradeBoundarySet(client, accountId);
  }

  const name = input.name !== undefined ? input.name.trim() : set.name;
  if (!name || name.length > 100) {
    throw new TenantAccessError('GRADE_BOUNDARIES_NAME_INVALID', 'Name required (max 100)');
  }

  await client.query('BEGIN');
  try {
    await client.query(
      `UPDATE grade_boundary_sets
       SET name = $2, status = 'active', is_current = true, updated_at = now()
       WHERE id = $1`,
      [set.id, name],
    );
    await client.query(`DELETE FROM grade_bands WHERE grade_boundary_set_id = $1`, [set.id]);
    for (const b of validated.normalized) {
      await client.query(
        `INSERT INTO grade_bands
           (id, grade_boundary_set_id, grade_label, min_score, max_score, remark, sequence_no)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [newId(), set.id, b.gradeLabel, b.minScore, b.maxScore, b.remark, b.sequenceNo],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('GRADE_BOUNDARIES_SAVE_FAILED', 'Could not save grade boundaries');
  }

  const loaded = await loadSet(client, set.id);
  if (!loaded) {
    throw new TenantAccessError('GRADE_BOUNDARIES_NOT_FOUND', 'Boundaries not found after save');
  }
  return loaded;
}
