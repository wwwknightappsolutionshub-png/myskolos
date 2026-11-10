import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import {
  assertClassSubject,
  iso,
  listLearningClassSubjectOptions,
  requireLearningStaff,
} from './learning-staff.js';

export type TrainersGuideStatus = 'draft' | 'ready' | 'archived';

export type TrainersGuide = {
  id: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  topic: string;
  objectives: string | null;
  durationMinutes: number;
  bodyText: string;
  status: TrainersGuideStatus;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  mine: boolean;
};

const LIST_SQL = `
  SELECT tg.*,
         cg.name AS class_name,
         s.code AS subject_code,
         s.name AS subject_name,
         COALESCE(sa.display_name, sa.email_normalized, 'Staff') AS created_by_name
  FROM trainers_guides tg
  JOIN class_groups cg ON cg.id = tg.class_group_id
  JOIN subjects s ON s.id = tg.subject_id
  JOIN school_accounts sa ON sa.id = tg.created_by
`;

function mapRow(row: Record<string, unknown>, accountId: string): TrainersGuide {
  return {
    id: String(row.id),
    classGroupId: String(row.class_group_id),
    className: String(row.class_name),
    subjectId: String(row.subject_id),
    subjectCode: String(row.subject_code),
    subjectName: String(row.subject_name),
    topic: String(row.topic),
    objectives: row.objectives != null ? String(row.objectives) : null,
    durationMinutes: Number(row.duration_minutes),
    bodyText: String(row.body_text),
    status: String(row.status) as TrainersGuideStatus,
    createdBy: String(row.created_by),
    createdByName: String(row.created_by_name ?? 'Staff'),
    createdAt: iso(row.created_at) ?? '',
    updatedAt: iso(row.updated_at) ?? '',
    mine: String(row.created_by) === accountId,
  };
}

export async function getTrainersGuideOptions(client: PoolClient, accountId: string) {
  await requireLearningStaff(client, accountId);
  return listLearningClassSubjectOptions(client);
}

export async function listTrainersGuides(
  client: PoolClient,
  accountId: string,
): Promise<{ guides: TrainersGuide[] }> {
  const { isAdmin } = await requireLearningStaff(client, accountId);
  const params: unknown[] = [];
  let where = `tg.status <> 'archived'`;
  if (!isAdmin) {
    params.push(accountId);
    where += ` AND tg.created_by = $${params.length}`;
  }
  const rows = await client.query(
    `${LIST_SQL} WHERE ${where} ORDER BY tg.created_at DESC LIMIT 200`,
    params,
  );
  return { guides: rows.rows.map((r) => mapRow(r, accountId)) };
}

export async function createTrainersGuide(
  client: PoolClient,
  accountId: string,
  input: {
    classGroupId: string;
    subjectId: string;
    topic: string;
    objectives?: string | null;
    durationMinutes?: number;
    bodyText: string;
  },
): Promise<TrainersGuide> {
  await requireLearningStaff(client, accountId);
  const classGroupId = String(input.classGroupId ?? '');
  const subjectId = String(input.subjectId ?? '');
  await assertClassSubject(client, classGroupId, subjectId);
  const topic = String(input.topic ?? '').trim().slice(0, 160);
  if (!topic) throw new TenantAccessError('GUIDE_TOPIC', 'Topic is required');
  const bodyText = String(input.bodyText ?? '').replace(/\r\n/g, '\n').trim();
  if (!bodyText) throw new TenantAccessError('GUIDE_BODY', 'Lesson outline text is required');
  if (bodyText.length > 100_000) {
    throw new TenantAccessError('GUIDE_BODY', 'Lesson outline is too long');
  }
  const durationMinutes = Number(input.durationMinutes ?? 40);
  if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 300) {
    throw new TenantAccessError('GUIDE_DURATION', 'Minutes must be 5–300');
  }
  const objectives = String(input.objectives ?? '').trim().slice(0, 4000) || null;
  const id = newId();
  await client.query(
    `INSERT INTO trainers_guides (
       id, class_group_id, subject_id, topic, objectives, duration_minutes, body_text, status, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'draft',$8)`,
    [id, classGroupId, subjectId, topic, objectives, durationMinutes, bodyText, accountId],
  );
  const rows = await client.query(`${LIST_SQL} WHERE tg.id = $1`, [id]);
  return mapRow(rows.rows[0]!, accountId);
}

export async function markTrainersGuideReady(
  client: PoolClient,
  accountId: string,
  guideId: string,
): Promise<TrainersGuide> {
  const { isAdmin } = await requireLearningStaff(client, accountId);
  const rows = await client.query(`${LIST_SQL} WHERE tg.id = $1`, [guideId]);
  const row = rows.rows[0];
  if (!row) throw new TenantAccessError('GUIDE_NOT_FOUND', 'Guide not found');
  if (!isAdmin && String(row.created_by) !== accountId) {
    throw new TenantAccessError('GUIDE_FORBIDDEN', 'Not allowed');
  }
  await client.query(
    `UPDATE trainers_guides SET status = 'ready', updated_at = now() WHERE id = $1`,
    [guideId],
  );
  const next = await client.query(`${LIST_SQL} WHERE tg.id = $1`, [guideId]);
  return mapRow(next.rows[0]!, accountId);
}

export async function archiveTrainersGuide(
  client: PoolClient,
  accountId: string,
  guideId: string,
): Promise<void> {
  const { isAdmin } = await requireLearningStaff(client, accountId);
  const rows = await client.query(`${LIST_SQL} WHERE tg.id = $1`, [guideId]);
  const row = rows.rows[0];
  if (!row) throw new TenantAccessError('GUIDE_NOT_FOUND', 'Guide not found');
  if (!isAdmin && String(row.created_by) !== accountId) {
    throw new TenantAccessError('GUIDE_FORBIDDEN', 'Not allowed');
  }
  await client.query(
    `UPDATE trainers_guides SET status = 'archived', updated_at = now() WHERE id = $1`,
    [guideId],
  );
}
