import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import {
  assertClassSubject,
  iso,
  listLearningClassSubjectOptions,
  requireLearningStaff,
} from './learning-staff.js';

export type QuestionDifficulty = 'easy' | 'medium' | 'hard';
export type QuestionStatus = 'draft' | 'approved' | 'retired';
export type CorrectOption = 'A' | 'B' | 'C' | 'D';

export type QuestionArchiveItem = {
  id: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  topic: string;
  stem: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: CorrectOption;
  difficulty: QuestionDifficulty;
  status: QuestionStatus;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  approvedAt: string | null;
  mine: boolean;
};

const LIST_SQL = `
  SELECT q.*,
         cg.name AS class_name,
         s.code AS subject_code,
         s.name AS subject_name,
         COALESCE(sa.display_name, sa.email_normalized, 'Staff') AS created_by_name
  FROM question_archive_items q
  JOIN class_groups cg ON cg.id = q.class_group_id
  JOIN subjects s ON s.id = q.subject_id
  JOIN school_accounts sa ON sa.id = q.created_by
`;

function mapRow(row: Record<string, unknown>, accountId: string): QuestionArchiveItem {
  return {
    id: String(row.id),
    classGroupId: String(row.class_group_id),
    className: String(row.class_name),
    subjectId: String(row.subject_id),
    subjectCode: String(row.subject_code),
    subjectName: String(row.subject_name),
    topic: String(row.topic),
    stem: String(row.stem),
    optionA: String(row.option_a),
    optionB: String(row.option_b),
    optionC: String(row.option_c),
    optionD: String(row.option_d),
    correctOption: String(row.correct_option) as CorrectOption,
    difficulty: String(row.difficulty) as QuestionDifficulty,
    status: String(row.status) as QuestionStatus,
    createdBy: String(row.created_by),
    createdByName: String(row.created_by_name ?? 'Staff'),
    createdAt: iso(row.created_at) ?? '',
    approvedAt: iso(row.approved_at),
    mine: String(row.created_by) === accountId,
  };
}

function trimRequired(value: string, field: string, max: number): string {
  const t = String(value ?? '').trim();
  if (!t) throw new TenantAccessError('QUESTION_INVALID', `${field} is required`);
  return t.slice(0, max);
}

export async function getQuestionArchiveOptions(client: PoolClient, accountId: string) {
  await requireLearningStaff(client, accountId);
  return listLearningClassSubjectOptions(client);
}

export async function listQuestionArchive(
  client: PoolClient,
  accountId: string,
  opts: {
    classGroupId?: string;
    subjectId?: string;
    status?: string;
    q?: string;
  } = {},
): Promise<{ questions: QuestionArchiveItem[]; counts: Record<QuestionStatus, number> }> {
  await requireLearningStaff(client, accountId);
  const params: unknown[] = [];
  const wheres: string[] = [];
  if (opts.classGroupId) {
    params.push(opts.classGroupId);
    wheres.push(`q.class_group_id = $${params.length}`);
  }
  if (opts.subjectId) {
    params.push(opts.subjectId);
    wheres.push(`q.subject_id = $${params.length}`);
  }
  if (opts.status && opts.status !== 'all') {
    params.push(opts.status);
    wheres.push(`q.status = $${params.length}`);
  } else if (!opts.status) {
    wheres.push(`q.status IN ('draft', 'approved')`);
  }
  if (opts.q?.trim()) {
    params.push(`%${opts.q.trim().toLowerCase()}%`);
    wheres.push(
      `(lower(q.topic) LIKE $${params.length} OR lower(q.stem) LIKE $${params.length})`,
    );
  }
  const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
  const rows = await client.query(
    `${LIST_SQL} ${whereSql} ORDER BY q.created_at DESC LIMIT 300`,
    params,
  );

  const countParams: unknown[] = [];
  const countWhere: string[] = [];
  if (opts.classGroupId) {
    countParams.push(opts.classGroupId);
    countWhere.push(`class_group_id = $${countParams.length}`);
  }
  if (opts.subjectId) {
    countParams.push(opts.subjectId);
    countWhere.push(`subject_id = $${countParams.length}`);
  }
  const countSql = countWhere.length ? `WHERE ${countWhere.join(' AND ')}` : '';
  const countsRes = await client.query<{ status: string; n: string }>(
    `SELECT status, count(*)::text AS n FROM question_archive_items ${countSql} GROUP BY status`,
    countParams,
  );
  const counts: Record<QuestionStatus, number> = { draft: 0, approved: 0, retired: 0 };
  for (const r of countsRes.rows) {
    const s = r.status as QuestionStatus;
    if (s in counts) counts[s] = Number(r.n);
  }

  return {
    questions: rows.rows.map((r) => mapRow(r, accountId)),
    counts,
  };
}

export async function createQuestionArchiveItem(
  client: PoolClient,
  accountId: string,
  input: {
    classGroupId: string;
    subjectId: string;
    topic: string;
    stem: string;
    optionA: string;
    optionB: string;
    optionC: string;
    optionD: string;
    correctOption: string;
    difficulty?: string;
  },
): Promise<QuestionArchiveItem> {
  await requireLearningStaff(client, accountId);
  const classGroupId = String(input.classGroupId ?? '');
  const subjectId = String(input.subjectId ?? '');
  await assertClassSubject(client, classGroupId, subjectId);
  const correct = String(input.correctOption ?? '').toUpperCase() as CorrectOption;
  if (!['A', 'B', 'C', 'D'].includes(correct)) {
    throw new TenantAccessError('QUESTION_INVALID', 'correctOption must be A–D');
  }
  const difficulty = (String(input.difficulty ?? 'medium').toLowerCase() ||
    'medium') as QuestionDifficulty;
  if (!['easy', 'medium', 'hard'].includes(difficulty)) {
    throw new TenantAccessError('QUESTION_INVALID', 'invalid difficulty');
  }
  const id = newId();
  await client.query(
    `INSERT INTO question_archive_items (
       id, class_group_id, subject_id, topic, stem,
       option_a, option_b, option_c, option_d, correct_option, difficulty, status, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'draft',$12)`,
    [
      id,
      classGroupId,
      subjectId,
      trimRequired(input.topic, 'topic', 160),
      trimRequired(input.stem, 'stem', 4000),
      trimRequired(input.optionA, 'optionA', 500),
      trimRequired(input.optionB, 'optionB', 500),
      trimRequired(input.optionC, 'optionC', 500),
      trimRequired(input.optionD, 'optionD', 500),
      correct,
      difficulty,
      accountId,
    ],
  );
  const rows = await client.query(`${LIST_SQL} WHERE q.id = $1`, [id]);
  return mapRow(rows.rows[0]!, accountId);
}

export async function setQuestionArchiveStatus(
  client: PoolClient,
  accountId: string,
  questionId: string,
  status: QuestionStatus,
): Promise<QuestionArchiveItem> {
  const { isAdmin } = await requireLearningStaff(client, accountId);
  const rows = await client.query(`${LIST_SQL} WHERE q.id = $1`, [questionId]);
  const row = rows.rows[0];
  if (!row) throw new TenantAccessError('QUESTION_NOT_FOUND', 'Question not found');
  const mine = String(row.created_by) === accountId;
  if (status === 'approved' && !isAdmin) {
    throw new TenantAccessError('ROLE_REQUIRED', 'Approving requires school_admin');
  }
  if (status === 'retired' && !isAdmin && !(mine && String(row.status) === 'draft')) {
    throw new TenantAccessError('QUESTION_FORBIDDEN', 'Not allowed to retire this question');
  }
  if (status === 'draft' && !isAdmin && !mine) {
    throw new TenantAccessError('QUESTION_FORBIDDEN', 'Not allowed');
  }
  await client.query(
    `UPDATE question_archive_items
     SET status = $2,
         approved_by = CASE WHEN $2 = 'approved' THEN $3 ELSE approved_by END,
         approved_at = CASE WHEN $2 = 'approved' THEN now() ELSE approved_at END,
         updated_at = now()
     WHERE id = $1`,
    [questionId, status, accountId],
  );
  const next = await client.query(`${LIST_SQL} WHERE q.id = $1`, [questionId]);
  return mapRow(next.rows[0]!, accountId);
}
