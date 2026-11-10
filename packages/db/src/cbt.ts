import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { requireLearningStaff } from './learning-staff.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPTIONS = new Set(['A', 'B', 'C', 'D']);

export type CbtExamStatus = 'draft' | 'published' | 'closed';
export type CbtAttemptStatus = 'in_progress' | 'submitted' | 'expired';

export type CbtExam = {
  id: string;
  examPaperId: string;
  paperTitle: string;
  classGroupId: string;
  className: string;
  subjectName: string;
  academicYearId: string | null;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  status: CbtExamStatus;
  questionCount: number;
  createdBy: string;
  canManage: boolean;
};

export type CbtAttemptQuestion = {
  questionId: string;
  sortOrder: number;
  marks: number;
  stem: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  selectedOption: string | null;
  correctOption?: string;
};

export type CbtAttempt = {
  id: string;
  examId: string;
  studentId: string;
  status: CbtAttemptStatus;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  remainingSeconds: number;
  score: number | null;
  maxScore: number | null;
  questions: CbtAttemptQuestion[];
};

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function requireInstant(value: string, field: string): Date {
  const d = new Date(String(value ?? ''));
  if (Number.isNaN(d.getTime())) {
    throw new TenantAccessError('VALIDATION_ERROR', `${field} must be an ISO timestamp`);
  }
  return d;
}

export function cbtRemainingSeconds(now: Date, deadline: Date): number {
  return Math.max(0, Math.floor((deadline.getTime() - now.getTime()) / 1000));
}

function iso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  return new Date(String(v)).toISOString();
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

async function recordEvent(
  client: PoolClient,
  attemptId: string,
  accountId: string,
  eventType: 'start' | 'resume' | 'save' | 'submit' | 'expire',
  detail?: string,
): Promise<void> {
  await client.query(
    `INSERT INTO cbt_events (id, attempt_id, actor_account_id, event_type, detail)
     VALUES ($1,$2,$3,$4,$5)`,
    [newId(), attemptId, accountId, eventType, detail ?? null],
  );
}

export async function authorisedCbtClassIds(
  client: PoolClient,
  accountId: string,
): Promise<{ admin: boolean; classIds: string[] | null }> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (admin) return { admin: true, classIds: null };
  const teacher = await accountHasRole(client, accountId, 'teacher');
  if (!teacher) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or teacher required');
  }
  const rows = await client.query(
    `SELECT o.class_group_id AS id
     FROM teaching_assignments t
     JOIN class_subject_offerings o ON o.id = t.class_subject_offering_id
     JOIN staff_profiles s ON s.id = t.staff_profile_id
     WHERE s.account_id = $1 AND t.status = 'active'
     UNION
     SELECT f.class_group_id AS id
     FROM form_teacher_assignments f
     JOIN staff_profiles s ON s.id = f.staff_profile_id
     WHERE s.account_id = $1 AND f.status = 'active'`,
    [accountId],
  );
  return { admin: false, classIds: rows.rows.map((r) => String(r.id)) };
}

async function linkedStudent(client: PoolClient, accountId: string): Promise<{
  studentId: string;
  classIds: string[];
}> {
  const student = await accountHasRole(client, accountId, 'student');
  if (!student) throw new TenantAccessError('ROLE_REQUIRED', 'student required');
  const profile = await client.query(
    `SELECT id FROM student_profiles WHERE account_id = $1 AND status = 'active'`,
    [accountId],
  );
  if (!profile.rows[0]) throw new TenantAccessError('CBT_NO_PROFILE', 'No linked student record');
  const studentId = String(profile.rows[0].id);
  const enrol = await client.query(
    `SELECT class_group_id FROM student_enrolments
     WHERE student_id = $1 AND status = 'enrolled'`,
    [studentId],
  );
  return { studentId, classIds: enrol.rows.map((r) => String(r.class_group_id)) };
}

const EXAM_SQL = `
  SELECT e.id, e.exam_paper_id, e.class_group_id, e.academic_year_id,
         e.starts_at, e.ends_at, e.duration_minutes, e.status, e.created_by,
         p.title AS paper_title, cg.name AS class_name, s.name AS subject_name,
         COALESCE(qc.cnt, 0)::int AS question_count
  FROM cbt_exams e
  JOIN exam_papers p ON p.id = e.exam_paper_id
  JOIN class_groups cg ON cg.id = e.class_group_id
  JOIN subjects s ON s.id = p.subject_id
  LEFT JOIN (
    SELECT exam_paper_id, count(*)::int AS cnt
    FROM exam_paper_questions
    GROUP BY exam_paper_id
  ) qc ON qc.exam_paper_id = p.id
`;

function mapExam(r: Record<string, unknown>, admin: boolean, accountId: string): CbtExam {
  return {
    id: String(r.id),
    examPaperId: String(r.exam_paper_id),
    paperTitle: String(r.paper_title),
    classGroupId: String(r.class_group_id),
    className: String(r.class_name),
    subjectName: String(r.subject_name),
    academicYearId: r.academic_year_id ? String(r.academic_year_id) : null,
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    durationMinutes: Number(r.duration_minutes),
    status: String(r.status) as CbtExamStatus,
    questionCount: Number(r.question_count ?? 0),
    createdBy: String(r.created_by),
    canManage: admin || String(r.created_by) === accountId,
  };
}

export async function listCbtPaperOptions(
  client: PoolClient,
  accountId: string,
): Promise<Array<{ id: string; title: string; classGroupId: string; className: string; durationMinutes: number }>> {
  const scope = await authorisedCbtClassIds(client, accountId);
  const params: unknown[] = [];
  let scopeSql = '';
  if (!scope.admin) {
    params.push(scope.classIds ?? []);
    scopeSql = ` AND p.class_group_id = ANY($1::uuid[])`;
  }
  const rows = await client.query(
    `SELECT p.id, p.title, p.class_group_id, cg.name AS class_name, p.time_allowed_minutes
     FROM exam_papers p
     JOIN class_groups cg ON cg.id = p.class_group_id
     WHERE p.status = 'final'${scopeSql}
     ORDER BY p.title
     LIMIT 200`,
    params,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    classGroupId: String(r.class_group_id),
    className: String(r.class_name),
    durationMinutes: Number(r.time_allowed_minutes),
  }));
}

export async function listCbtExams(client: PoolClient, accountId: string): Promise<CbtExam[]> {
  const isStudent = await accountHasRole(client, accountId, 'student');
  const isStaff =
    (await accountHasRole(client, accountId, 'school_admin')) ||
    (await accountHasRole(client, accountId, 'teacher'));
  if (isStaff) {
    const scope = await authorisedCbtClassIds(client, accountId);
    const params: unknown[] = [];
    let where = '';
    if (!scope.admin) {
      params.push(scope.classIds ?? []);
      where = ` WHERE e.class_group_id = ANY($1::uuid[])`;
    }
    const rows = await client.query(
      `${EXAM_SQL}${where} ORDER BY e.starts_at DESC LIMIT 100`,
      params,
    );
    return rows.rows.map((r) => mapExam(r as Record<string, unknown>, scope.admin, accountId));
  }
  if (isStudent) {
    const linked = await linkedStudent(client, accountId);
    const rows = await client.query(
      `${EXAM_SQL}
       WHERE e.status = 'published' AND e.class_group_id = ANY($1::uuid[])
       ORDER BY e.starts_at DESC LIMIT 100`,
      [linked.classIds],
    );
    return rows.rows.map((r) => mapExam(r as Record<string, unknown>, false, accountId));
  }
  throw new TenantAccessError('ROLE_REQUIRED', 'school_admin, teacher or student required');
}

async function loadExamRow(
  client: PoolClient,
  examId: string,
): Promise<Record<string, unknown>> {
  const row = await client.query(`${EXAM_SQL} WHERE e.id = $1`, [examId]);
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'CBT exam not found');
  return row.rows[0] as Record<string, unknown>;
}

export async function getCbtExam(
  client: PoolClient,
  accountId: string,
  examId: string,
): Promise<{
  exam: CbtExam;
  attempts?: Array<{
    id: string;
    studentId: string;
    studentName: string;
    status: CbtAttemptStatus;
    score: number | null;
    maxScore: number | null;
    submittedAt: string | null;
  }>;
}> {
  const id = requireUuid(examId, 'examId');
  const raw = await loadExamRow(client, id);
  const isStaff =
    (await accountHasRole(client, accountId, 'school_admin')) ||
    (await accountHasRole(client, accountId, 'teacher'));
  if (isStaff) {
    const scope = await authorisedCbtClassIds(client, accountId);
    if (!scope.admin && !scope.classIds?.includes(String(raw.class_group_id))) {
      throw new TenantAccessError('CBT_FORBIDDEN', 'Not assigned to this class');
    }
    const exam = mapExam(raw, scope.admin, accountId);
    const attempts = await client.query(
      `SELECT a.id, a.student_id, a.status, a.score, a.max_score, a.submitted_at,
              sp.given_name, sp.family_name
       FROM cbt_attempts a
       JOIN student_profiles sp ON sp.id = a.student_id
       WHERE a.exam_id = $1
       ORDER BY sp.family_name, sp.given_name`,
      [id],
    );
    return {
      exam,
      attempts: attempts.rows.map((r) => ({
        id: String(r.id),
        studentId: String(r.student_id),
        studentName: `${r.given_name} ${r.family_name}`,
        status: String(r.status) as CbtAttemptStatus,
        score: r.score == null ? null : Number(r.score),
        maxScore: r.max_score == null ? null : Number(r.max_score),
        submittedAt: r.submitted_at ? iso(r.submitted_at) : null,
      })),
    };
  }
  const linked = await linkedStudent(client, accountId);
  if (!linked.classIds.includes(String(raw.class_group_id))) {
    throw new TenantAccessError('CBT_FORBIDDEN', 'Not enrolled in this class');
  }
  if (String(raw.status) === 'draft') {
    throw new TenantAccessError('NOT_FOUND', 'CBT exam not found');
  }
  return { exam: mapExam(raw, false, accountId) };
}

export async function createCbtExam(
  client: PoolClient,
  accountId: string,
  input: { examPaperId: string; startsAt: string; endsAt: string; durationMinutes?: number },
): Promise<CbtExam> {
  const scope = await authorisedCbtClassIds(client, accountId);
  const paperId = requireUuid(input.examPaperId, 'examPaperId');
  const paper = await client.query(
    `SELECT id, class_group_id, academic_year_id, status, time_allowed_minutes, title
     FROM exam_papers WHERE id = $1`,
    [paperId],
  );
  if (!paper.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Exam paper not found');
  if (String(paper.rows[0].status) !== 'final') {
    throw new TenantAccessError('CBT_PAPER_NOT_FINAL', 'Only a final exam paper can be scheduled');
  }
  const classGroupId = String(paper.rows[0].class_group_id);
  if (!scope.admin && !scope.classIds?.includes(classGroupId)) {
    throw new TenantAccessError('CBT_FORBIDDEN', 'Not assigned to this class');
  }
  const qn = await client.query(
    `SELECT count(*)::int AS c FROM exam_paper_questions WHERE exam_paper_id = $1`,
    [paperId],
  );
  if (Number(qn.rows[0]?.c ?? 0) < 1) {
    throw new TenantAccessError('CBT_EMPTY', 'Paper has no questions');
  }
  const startsAt = requireInstant(input.startsAt, 'startsAt');
  const endsAt = requireInstant(input.endsAt, 'endsAt');
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw new TenantAccessError('VALIDATION_ERROR', 'endsAt must be after startsAt');
  }
  const durationMinutes = Number(input.durationMinutes ?? paper.rows[0].time_allowed_minutes);
  if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 600) {
    throw new TenantAccessError('VALIDATION_ERROR', 'durationMinutes must be 5–600');
  }
  const id = newId();
  await client.query(
    `INSERT INTO cbt_exams (
       id, exam_paper_id, class_group_id, academic_year_id, starts_at, ends_at,
       duration_minutes, status, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'draft',$8)`,
    [
      id,
      paperId,
      classGroupId,
      paper.rows[0].academic_year_id,
      startsAt.toISOString(),
      endsAt.toISOString(),
      durationMinutes,
      accountId,
    ],
  );
  await audit(
    client,
    accountId,
    'cbt.exam.create',
    'cbt_exam',
    id,
    `Draft CBT "${String(paper.rows[0].title)}" ${startsAt.toISOString()}–${endsAt.toISOString()}`,
  );
  const created = await loadExamRow(client, id);
  return mapExam(created, scope.admin, accountId);
}

export async function publishCbtExam(
  client: PoolClient,
  accountId: string,
  examId: string,
): Promise<CbtExam> {
  const { exam } = await getCbtExam(client, accountId, examId);
  if (!exam.canManage) throw new TenantAccessError('CBT_FORBIDDEN', 'Only the author or school admin may publish');
  if (exam.status !== 'draft') {
    throw new TenantAccessError('CBT_STATUS', 'Only a draft exam can be published');
  }
  await client.query(
    `UPDATE cbt_exams SET status = 'published', published_at = now() WHERE id = $1`,
    [exam.id],
  );
  await audit(client, accountId, 'cbt.exam.publish', 'cbt_exam', exam.id, `Published "${exam.paperTitle}"`);
  const scope = await authorisedCbtClassIds(client, accountId);
  return mapExam(await loadExamRow(client, exam.id), scope.admin, accountId);
}

export async function closeCbtExam(
  client: PoolClient,
  accountId: string,
  examId: string,
): Promise<CbtExam> {
  const { exam } = await getCbtExam(client, accountId, examId);
  if (!exam.canManage) throw new TenantAccessError('CBT_FORBIDDEN', 'Only the author or school admin may close');
  if (exam.status !== 'published') {
    throw new TenantAccessError('CBT_STATUS', 'Only a published exam can be closed');
  }
  const open = await client.query(
    `SELECT id FROM cbt_attempts WHERE exam_id = $1 AND status = 'in_progress'`,
    [exam.id],
  );
  for (const row of open.rows) {
    await finaliseAttempt(client, accountId, String(row.id), 'expired');
  }
  await client.query(
    `UPDATE cbt_exams SET status = 'closed', closed_at = now() WHERE id = $1`,
    [exam.id],
  );
  await audit(client, accountId, 'cbt.exam.close', 'cbt_exam', exam.id, `Closed "${exam.paperTitle}"`);
  const scope = await authorisedCbtClassIds(client, accountId);
  return mapExam(await loadExamRow(client, exam.id), scope.admin, accountId);
}

async function scoreAttempt(client: PoolClient, attemptId: string): Promise<{ score: number; max: number }> {
  const rows = await client.query(
    `SELECT epq.marks, q.correct_option, a.selected_option
     FROM cbt_attempts att
     JOIN cbt_exams e ON e.id = att.exam_id
     JOIN exam_paper_questions epq ON epq.exam_paper_id = e.exam_paper_id
     JOIN question_archive_items q ON q.id = epq.question_id
     LEFT JOIN cbt_answers a ON a.attempt_id = att.id AND a.question_id = epq.question_id
     WHERE att.id = $1`,
    [attemptId],
  );
  let score = 0;
  let max = 0;
  for (const r of rows.rows) {
    const marks = Number(r.marks);
    max += marks;
    if (r.selected_option && String(r.selected_option) === String(r.correct_option)) score += marks;
  }
  return { score, max };
}

async function finaliseAttempt(
  client: PoolClient,
  accountId: string,
  attemptId: string,
  status: 'submitted' | 'expired',
): Promise<void> {
  const { score, max } = await scoreAttempt(client, attemptId);
  await client.query(
    `UPDATE cbt_attempts
     SET status = $2, submitted_at = now(), score = $3, max_score = $4
     WHERE id = $1 AND status = 'in_progress'`,
    [attemptId, status, score, max],
  );
  await recordEvent(client, attemptId, accountId, status === 'expired' ? 'expire' : 'submit', `${score}/${max}`);
  await audit(
    client,
    accountId,
    status === 'expired' ? 'cbt.attempt.expire' : 'cbt.attempt.submit',
    'cbt_attempt',
    attemptId,
    `${status} ${score}/${max}`,
  );
}

async function maybeExpire(client: PoolClient, accountId: string, attemptId: string): Promise<void> {
  const row = await client.query(
    `SELECT status, deadline_at FROM cbt_attempts WHERE id = $1`,
    [attemptId],
  );
  if (!row.rows[0] || String(row.rows[0].status) !== 'in_progress') return;
  if (new Date(row.rows[0].deadline_at).getTime() <= Date.now()) {
    await finaliseAttempt(client, accountId, attemptId, 'expired');
  }
}

async function loadAttempt(
  client: PoolClient,
  accountId: string,
  attemptId: string,
  revealKey: boolean,
): Promise<CbtAttempt> {
  const row = await client.query(
    `SELECT a.*, e.exam_paper_id
     FROM cbt_attempts a
     JOIN cbt_exams e ON e.id = a.exam_id
     WHERE a.id = $1`,
    [attemptId],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Attempt not found');
  const att = row.rows[0] as Record<string, unknown>;
  const qs = await client.query(
    `SELECT epq.question_id, epq.sort_order, epq.marks, q.stem,
            q.option_a, q.option_b, q.option_c, q.option_d, q.correct_option,
            ans.selected_option
     FROM exam_paper_questions epq
     JOIN question_archive_items q ON q.id = epq.question_id
     LEFT JOIN cbt_answers ans ON ans.attempt_id = $1 AND ans.question_id = epq.question_id
     WHERE epq.exam_paper_id = $2
     ORDER BY epq.sort_order`,
    [attemptId, att.exam_paper_id],
  );
  const deadline = new Date(String(att.deadline_at));
  const status = String(att.status) as CbtAttemptStatus;
  const showKey = revealKey && status !== 'in_progress';
  return {
    id: String(att.id),
    examId: String(att.exam_id),
    studentId: String(att.student_id),
    status,
    startedAt: iso(att.started_at),
    deadlineAt: iso(att.deadline_at),
    submittedAt: att.submitted_at ? iso(att.submitted_at) : null,
    remainingSeconds: status === 'in_progress' ? cbtRemainingSeconds(new Date(), deadline) : 0,
    score: att.score == null ? null : Number(att.score),
    maxScore: att.max_score == null ? null : Number(att.max_score),
    questions: qs.rows.map((q) => ({
      questionId: String(q.question_id),
      sortOrder: Number(q.sort_order),
      marks: Number(q.marks),
      stem: String(q.stem),
      optionA: String(q.option_a),
      optionB: String(q.option_b),
      optionC: String(q.option_c),
      optionD: String(q.option_d),
      selectedOption: q.selected_option ? String(q.selected_option) : null,
      ...(showKey ? { correctOption: String(q.correct_option) } : {}),
    })),
  };
}

export async function startCbtAttempt(
  client: PoolClient,
  accountId: string,
  examId: string,
): Promise<CbtAttempt> {
  const linked = await linkedStudent(client, accountId);
  const exam = await loadExamRow(client, requireUuid(examId, 'examId'));
  if (!linked.classIds.includes(String(exam.class_group_id))) {
    throw new TenantAccessError('CBT_FORBIDDEN', 'Not enrolled in this class');
  }
  if (String(exam.status) !== 'published') {
    throw new TenantAccessError('CBT_NOT_OPEN', 'Exam is not open');
  }
  const now = Date.now();
  if (now < new Date(String(exam.starts_at)).getTime() || now > new Date(String(exam.ends_at)).getTime()) {
    throw new TenantAccessError('CBT_WINDOW', 'Outside the exam window');
  }
  const existing = await client.query(
    `SELECT id, status FROM cbt_attempts WHERE exam_id = $1 AND student_id = $2`,
    [exam.id, linked.studentId],
  );
  if (existing.rows[0]) {
    const attemptId = String(existing.rows[0].id);
    await maybeExpire(client, accountId, attemptId);
    const after = await client.query(`SELECT status FROM cbt_attempts WHERE id = $1`, [attemptId]);
    if (String(after.rows[0].status) === 'in_progress') {
      await recordEvent(client, attemptId, accountId, 'resume');
    }
    return loadAttempt(client, accountId, attemptId, true);
  }
  const durationMs = Number(exam.duration_minutes) * 60_000;
  const windowEnd = new Date(String(exam.ends_at)).getTime();
  const deadline = new Date(Math.min(Date.now() + durationMs, windowEnd));
  const attemptId = newId();
  await client.query(
    `INSERT INTO cbt_attempts (id, exam_id, student_id, started_at, deadline_at, status)
     VALUES ($1,$2,$3,now(),$4,'in_progress')`,
    [attemptId, exam.id, linked.studentId, deadline.toISOString()],
  );
  await recordEvent(client, attemptId, accountId, 'start');
  await audit(client, accountId, 'cbt.attempt.start', 'cbt_attempt', attemptId, `Started exam ${exam.id}`);
  return loadAttempt(client, accountId, attemptId, false);
}

async function assertOwnInProgress(
  client: PoolClient,
  accountId: string,
  attemptId: string,
): Promise<string> {
  const linked = await linkedStudent(client, accountId);
  await maybeExpire(client, accountId, attemptId);
  const row = await client.query(
    `SELECT id, student_id, status FROM cbt_attempts WHERE id = $1`,
    [attemptId],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Attempt not found');
  if (String(row.rows[0].student_id) !== linked.studentId) {
    throw new TenantAccessError('CBT_FORBIDDEN', 'Not your attempt');
  }
  const status = String(row.rows[0].status);
  if (status !== 'in_progress') {
    throw new TenantAccessError(
      status === 'submitted' ? 'CBT_ALREADY_SUBMITTED' : 'CBT_EXPIRED',
      'Attempt is no longer in progress',
    );
  }
  return String(row.rows[0].id);
}

export async function saveCbtAnswers(
  client: PoolClient,
  accountId: string,
  attemptId: string,
  answers: Array<{ questionId: string; selectedOption: string }>,
): Promise<CbtAttempt> {
  const id = await assertOwnInProgress(client, accountId, requireUuid(attemptId, 'attemptId'));
  if (!Array.isArray(answers) || answers.length === 0) {
    throw new TenantAccessError('VALIDATION_ERROR', 'answers are required');
  }
  if (answers.length > 200) throw new TenantAccessError('VALIDATION_ERROR', 'too many answers');
  const allowed = await client.query(
    `SELECT epq.question_id
     FROM cbt_attempts a
     JOIN cbt_exams e ON e.id = a.exam_id
     JOIN exam_paper_questions epq ON epq.exam_paper_id = e.exam_paper_id
     WHERE a.id = $1`,
    [id],
  );
  const allowedIds = new Set(allowed.rows.map((r) => String(r.question_id)));
  for (const ans of answers) {
    const qid = requireUuid(String(ans.questionId ?? ''), 'questionId');
    const opt = String(ans.selectedOption ?? '').toUpperCase();
    if (!OPTIONS.has(opt)) throw new TenantAccessError('VALIDATION_ERROR', 'selectedOption must be A–D');
    if (!allowedIds.has(qid)) throw new TenantAccessError('CBT_QUESTION', 'Question is not on this paper');
    await client.query(
      `INSERT INTO cbt_answers (attempt_id, question_id, selected_option, updated_at)
       VALUES ($1,$2,$3,now())
       ON CONFLICT (attempt_id, question_id)
       DO UPDATE SET selected_option = EXCLUDED.selected_option, updated_at = now()`,
      [id, qid, opt],
    );
  }
  await recordEvent(client, id, accountId, 'save', `${answers.length} answers`);
  return loadAttempt(client, accountId, id, false);
}

export async function submitCbtAttempt(
  client: PoolClient,
  accountId: string,
  attemptId: string,
): Promise<CbtAttempt> {
  const id = await assertOwnInProgress(client, accountId, requireUuid(attemptId, 'attemptId'));
  await finaliseAttempt(client, accountId, id, 'submitted');
  return loadAttempt(client, accountId, id, true);
}

export async function getCbtAttempt(
  client: PoolClient,
  accountId: string,
  attemptId: string,
): Promise<CbtAttempt> {
  const id = requireUuid(attemptId, 'attemptId');
  const isStaff =
    (await accountHasRole(client, accountId, 'school_admin')) ||
    (await accountHasRole(client, accountId, 'teacher'));
  if (isStaff) {
    await requireLearningStaff(client, accountId);
    const row = await client.query(
      `SELECT a.id, e.class_group_id FROM cbt_attempts a
       JOIN cbt_exams e ON e.id = a.exam_id WHERE a.id = $1`,
      [id],
    );
    if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Attempt not found');
    const scope = await authorisedCbtClassIds(client, accountId);
    if (!scope.admin && !scope.classIds?.includes(String(row.rows[0].class_group_id))) {
      throw new TenantAccessError('CBT_FORBIDDEN', 'Not assigned to this class');
    }
    await maybeExpire(client, accountId, id);
    return loadAttempt(client, accountId, id, true);
  }
  const linked = await linkedStudent(client, accountId);
  await maybeExpire(client, accountId, id);
  const own = await client.query(`SELECT student_id FROM cbt_attempts WHERE id = $1`, [id]);
  if (!own.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Attempt not found');
  if (String(own.rows[0].student_id) !== linked.studentId) {
    throw new TenantAccessError('CBT_FORBIDDEN', 'Not your attempt');
  }
  const after = await client.query(`SELECT status FROM cbt_attempts WHERE id = $1`, [id]);
  return loadAttempt(client, accountId, id, String(after.rows[0].status) !== 'in_progress');
}
