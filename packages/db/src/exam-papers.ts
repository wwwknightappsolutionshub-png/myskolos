import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { ensureDefaultGradingScheme } from './grading-scheme.js';
import {
  assertClassSubject,
  iso,
  listLearningClassSubjectOptions,
  requireLearningStaff,
} from './learning-staff.js';

export type ExamPaperStatus = 'draft' | 'final' | 'archived';

export type ExamPaper = {
  id: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  academicYearId: string | null;
  title: string;
  timeAllowedMinutes: number;
  versionCount: number;
  gradebookColumnKey: string | null;
  status: ExamPaperStatus;
  questionCount: number;
  totalMarks: number;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  finalizedAt: string | null;
  mine: boolean;
};

export type ExamPaperDetail = ExamPaper & {
  questions: Array<{
    id: string;
    questionId: string;
    sortOrder: number;
    marks: number;
    topic: string;
    stem: string;
    correctOption: string;
  }>;
};

const LIST_SQL = `
  SELECT ep.*,
         cg.name AS class_name,
         s.code AS subject_code,
         s.name AS subject_name,
         COALESCE(sa.display_name, sa.email_normalized, 'Staff') AS created_by_name,
         COALESCE(qc.cnt, 0)::int AS question_count,
         COALESCE(qc.marks, 0)::float AS total_marks
  FROM exam_papers ep
  JOIN class_groups cg ON cg.id = ep.class_group_id
  JOIN subjects s ON s.id = ep.subject_id
  JOIN school_accounts sa ON sa.id = ep.created_by
  LEFT JOIN (
    SELECT exam_paper_id, count(*)::int AS cnt, coalesce(sum(marks),0)::float AS marks
    FROM exam_paper_questions
    GROUP BY exam_paper_id
  ) qc ON qc.exam_paper_id = ep.id
`;

function mapPaper(row: Record<string, unknown>, accountId: string): ExamPaper {
  return {
    id: String(row.id),
    classGroupId: String(row.class_group_id),
    className: String(row.class_name),
    subjectId: String(row.subject_id),
    subjectCode: String(row.subject_code),
    subjectName: String(row.subject_name),
    academicYearId: row.academic_year_id ? String(row.academic_year_id) : null,
    title: String(row.title),
    timeAllowedMinutes: Number(row.time_allowed_minutes),
    versionCount: Number(row.version_count),
    gradebookColumnKey: row.gradebook_column_key ? String(row.gradebook_column_key) : null,
    status: String(row.status) as ExamPaperStatus,
    questionCount: Number(row.question_count ?? 0),
    totalMarks: Number(row.total_marks ?? 0),
    createdBy: String(row.created_by),
    createdByName: String(row.created_by_name ?? 'Staff'),
    createdAt: iso(row.created_at) ?? '',
    finalizedAt: iso(row.finalized_at),
    mine: String(row.created_by) === accountId,
  };
}

export async function getExamPaperOptions(client: PoolClient, accountId: string) {
  await requireLearningStaff(client, accountId);
  const base = await listLearningClassSubjectOptions(client);
  const scheme = await ensureDefaultGradingScheme(client, accountId);
  return {
    ...base,
    gradebookColumns: [
      { key: '', label: 'None' },
      ...scheme.components.map((c) => ({ key: c.key, label: c.label })),
    ],
  };
}

export async function listExamPapers(
  client: PoolClient,
  accountId: string,
): Promise<{ papers: ExamPaper[] }> {
  await requireLearningStaff(client, accountId);
  const rows = await client.query(
    `${LIST_SQL} WHERE ep.status <> 'archived' ORDER BY ep.created_at DESC LIMIT 200`,
  );
  return { papers: rows.rows.map((r) => mapPaper(r, accountId)) };
}

export async function getExamPaper(
  client: PoolClient,
  accountId: string,
  paperId: string,
): Promise<ExamPaperDetail> {
  await requireLearningStaff(client, accountId);
  const rows = await client.query(`${LIST_SQL} WHERE ep.id = $1`, [paperId]);
  const row = rows.rows[0];
  if (!row) throw new TenantAccessError('EXAM_NOT_FOUND', 'Paper not found');
  const paper = mapPaper(row, accountId);
  const qs = await client.query(
    `SELECT epq.id, epq.question_id, epq.sort_order, epq.marks,
            q.topic, q.stem, q.correct_option
     FROM exam_paper_questions epq
     JOIN question_archive_items q ON q.id = epq.question_id
     WHERE epq.exam_paper_id = $1
     ORDER BY epq.sort_order ASC`,
    [paperId],
  );
  return {
    ...paper,
    questions: qs.rows.map((r) => ({
      id: String(r.id),
      questionId: String(r.question_id),
      sortOrder: Number(r.sort_order),
      marks: Number(r.marks),
      topic: String(r.topic),
      stem: String(r.stem),
      correctOption: String(r.correct_option),
    })),
  };
}

export async function createExamPaper(
  client: PoolClient,
  accountId: string,
  input: {
    classGroupId: string;
    subjectId: string;
    academicYearId?: string | null;
    title: string;
    timeAllowedMinutes?: number;
    versionCount?: number;
    gradebookColumnKey?: string | null;
  },
): Promise<ExamPaper> {
  await requireLearningStaff(client, accountId);
  const classGroupId = String(input.classGroupId ?? '');
  const subjectId = String(input.subjectId ?? '');
  await assertClassSubject(client, classGroupId, subjectId);
  const title = String(input.title ?? '').trim().slice(0, 160);
  if (!title) throw new TenantAccessError('EXAM_TITLE', 'Title is required');
  const timeAllowedMinutes = Number(input.timeAllowedMinutes ?? 90);
  if (!Number.isFinite(timeAllowedMinutes) || timeAllowedMinutes < 5 || timeAllowedMinutes > 600) {
    throw new TenantAccessError('EXAM_TIME', 'Time allowed must be 5–600 minutes');
  }
  const versionCount = Number(input.versionCount ?? 1);
  if (![1, 2, 3, 4].includes(versionCount)) {
    throw new TenantAccessError('EXAM_VERSIONS', 'Versions must be 1–4');
  }
  let gradebookColumnKey = input.gradebookColumnKey
    ? String(input.gradebookColumnKey).trim()
    : null;
  if (gradebookColumnKey === '') gradebookColumnKey = null;
  if (gradebookColumnKey) {
    const scheme = await ensureDefaultGradingScheme(client, accountId);
    if (!scheme.components.some((c) => c.key === gradebookColumnKey)) {
      throw new TenantAccessError('EXAM_GRADEBOOK', 'Unknown gradebook column');
    }
  }
  const academicYearId = input.academicYearId ? String(input.academicYearId) : null;
  const id = newId();
  await client.query(
    `INSERT INTO exam_papers (
       id, class_group_id, subject_id, academic_year_id, title,
       time_allowed_minutes, version_count, gradebook_column_key, status, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9)`,
    [
      id,
      classGroupId,
      subjectId,
      academicYearId,
      title,
      timeAllowedMinutes,
      versionCount,
      gradebookColumnKey,
      accountId,
    ],
  );
  const rows = await client.query(`${LIST_SQL} WHERE ep.id = $1`, [id]);
  return mapPaper(rows.rows[0]!, accountId);
}

export async function addQuestionToExamPaper(
  client: PoolClient,
  accountId: string,
  paperId: string,
  input: { questionId: string; marks?: number },
): Promise<ExamPaperDetail> {
  const { isAdmin } = await requireLearningStaff(client, accountId);
  const paper = await getExamPaper(client, accountId, paperId);
  if (paper.status !== 'draft') {
    throw new TenantAccessError('EXAM_STATUS', 'Only draft papers can be edited');
  }
  if (!isAdmin && !paper.mine) {
    throw new TenantAccessError('EXAM_FORBIDDEN', 'Not allowed');
  }
  const q = await client.query(
    `SELECT id, class_group_id, subject_id, status FROM question_archive_items WHERE id = $1`,
    [input.questionId],
  );
  const qr = q.rows[0];
  if (!qr) throw new TenantAccessError('QUESTION_NOT_FOUND', 'Question not found');
  if (String(qr.status) !== 'approved') {
    throw new TenantAccessError('QUESTION_NOT_APPROVED', 'Only approved questions can be added');
  }
  if (
    String(qr.class_group_id) !== paper.classGroupId ||
    String(qr.subject_id) !== paper.subjectId
  ) {
    throw new TenantAccessError('QUESTION_MISMATCH', 'Question class/subject must match the paper');
  }
  const marks = Number(input.marks ?? 1);
  if (!Number.isFinite(marks) || marks <= 0 || marks > 1000) {
    throw new TenantAccessError('EXAM_MARKS', 'Marks must be positive');
  }
  const sort = paper.questions.length + 1;
  await client.query(
    `INSERT INTO exam_paper_questions (id, exam_paper_id, question_id, sort_order, marks)
     VALUES ($1,$2,$3,$4,$5)`,
    [newId(), paperId, input.questionId, sort, marks],
  );
  await client.query(`UPDATE exam_papers SET updated_at = now() WHERE id = $1`, [paperId]);
  return getExamPaper(client, accountId, paperId);
}

export async function finalizeExamPaper(
  client: PoolClient,
  accountId: string,
  paperId: string,
): Promise<ExamPaperDetail> {
  const { isAdmin } = await requireLearningStaff(client, accountId);
  const paper = await getExamPaper(client, accountId, paperId);
  if (!isAdmin && !paper.mine) {
    throw new TenantAccessError('EXAM_FORBIDDEN', 'Not allowed');
  }
  if (paper.status !== 'draft') {
    throw new TenantAccessError('EXAM_STATUS', 'Only draft papers can be finalised');
  }
  if (paper.questionCount < 1) {
    throw new TenantAccessError('EXAM_EMPTY', 'Add at least one approved question before finalising');
  }
  await client.query(
    `UPDATE exam_papers SET status = 'final', finalized_at = now(), updated_at = now() WHERE id = $1`,
    [paperId],
  );
  return getExamPaper(client, accountId, paperId);
}

export async function archiveExamPaper(
  client: PoolClient,
  accountId: string,
  paperId: string,
): Promise<void> {
  const { isAdmin } = await requireLearningStaff(client, accountId);
  const paper = await getExamPaper(client, accountId, paperId);
  if (!isAdmin && !paper.mine) {
    throw new TenantAccessError('EXAM_FORBIDDEN', 'Not allowed');
  }
  await client.query(
    `UPDATE exam_papers SET status = 'archived', updated_at = now() WHERE id = $1`,
    [paperId],
  );
}
