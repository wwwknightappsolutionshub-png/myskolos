import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { getAcademicTerm } from './academics.js';
import { accountHasRole } from './school-setup.js';
import { assertCanManageOfferingAssessments } from './assignments.js';
import { listEligiblePupils } from './assessments.js';
import { getCurrentGradeBoundarySet } from './grade-boundaries.js';
import { letterForPercent } from './grade-logbook.js';
import { getActiveDocumentTemplate } from './documents.js';

/** Unapproved engineering default. Not a WAEC/ministry/state grading formula. */
export const RESULT_POLICY_ID = 'myskolos.snapshot.v1';
export const RESULT_POLICY_APPROVAL = 'unapproved_engineering_default';

export const RESULT_STATUSES = ['draft', 'finalized', 'published', 'superseded'] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export interface ResultAssessmentLine {
  assessmentId: string;
  title: string;
  assessmentType: string;
  status: string;
  maxScore: number;
  weight: number | null;
  score: number | null;
  missing: boolean;
}

export interface ResultPayload {
  policyId: string;
  policyApproval: string;
  aggregatesAvailable: boolean;
  termTotal: number | null;
  gradeLabel: string | null;
  commentText: string | null;
  student: {
    id: string;
    admissionNumber: string;
    givenName: string;
    familyName: string;
  };
  enrolment: { id: string; classGroupId: string; className: string };
  offering: {
    id: string;
    subjectId: string;
    subjectCode: string;
    subjectName: string;
  };
  academicYear: { id: string; name: string };
  academicTerm: { id: string; name: string; startsOn: string; endsOn: string };
  assessments: ResultAssessmentLine[];
}

export interface ResultSnapshot {
  id: string;
  studentId: string;
  enrolmentId: string;
  classGroupId: string;
  classSubjectOfferingId: string;
  academicYearId: string;
  academicTermId: string;
  versionNo: number;
  status: ResultStatus;
  policyId: string;
  completeness: 'complete' | 'incomplete';
  missingCount: number;
  enteredCount: number;
  assessmentCount: number;
  termTotal: number | null;
  gradeLabel: string | null;
  commentText: string | null;
  payload: ResultPayload;
  generatedAt: string;
  finalizedAt: string | null;
  publishedAt: string | null;
  supersedesId: string | null;
  supersededBy: string | null;
  supersedeReason: string | null;
}

export interface ResultPreviewRow {
  studentId: string;
  enrolmentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  assessmentCount: number;
  enteredCount: number;
  missingCount: number;
  completeness: 'complete' | 'incomplete';
  currentSnapshot: ResultSnapshot | null;
}

function asNumber(value: unknown): number {
  return Number(value);
}

function mapSnapshot(r: Record<string, unknown>): ResultSnapshot {
  return {
    id: String(r.id),
    studentId: String(r.student_id),
    enrolmentId: String(r.enrolment_id),
    classGroupId: String(r.class_group_id),
    classSubjectOfferingId: String(r.class_subject_offering_id),
    academicYearId: String(r.academic_year_id),
    academicTermId: String(r.academic_term_id),
    versionNo: Number(r.version_no),
    status: r.status as ResultStatus,
    policyId: String(r.policy_id),
    completeness: r.completeness as 'complete' | 'incomplete',
    missingCount: Number(r.missing_count),
    enteredCount: Number(r.entered_count),
    assessmentCount: Number(r.assessment_count),
    termTotal: r.term_total == null ? null : asNumber(r.term_total),
    gradeLabel: r.grade_label == null ? null : String(r.grade_label),
    commentText: r.comment_text == null ? null : String(r.comment_text),
    payload: r.payload as ResultPayload,
    generatedAt: new Date(r.generated_at as string).toISOString(),
    finalizedAt: r.finalized_at ? new Date(r.finalized_at as string).toISOString() : null,
    publishedAt: r.published_at ? new Date(r.published_at as string).toISOString() : null,
    supersedesId: r.supersedes_id ? String(r.supersedes_id) : null,
    supersededBy: r.superseded_by ? String(r.superseded_by) : null,
    supersedeReason: r.supersede_reason ? String(r.supersede_reason) : null,
  };
}

async function assertResultActor(client: PoolClient, accountId: string): Promise<void> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const teacher = await accountHasRole(client, accountId, 'teacher');
  if (!admin && !teacher) {
    throw new TenantAccessError(
      'RESULT_SCOPE_REQUIRED',
      'Results require school_admin or an active subject teaching assignment',
    );
  }
}

async function assertCanApprove(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError(
      'RESULT_APPROVE_REQUIRED',
      'Finalizing or publishing results requires school_admin',
    );
  }
}

async function loadOffering(client: PoolClient, offeringId: string) {
  const result = await client.query(
    `SELECT o.id, o.class_group_id, o.subject_id, o.academic_year_id,
            c.name AS class_name, y.name AS year_name,
            s.code AS subject_code, s.name AS subject_name
     FROM class_subject_offerings o
     JOIN class_groups c ON c.id = o.class_group_id
     JOIN academic_years y ON y.id = o.academic_year_id
     JOIN subjects s ON s.id = o.subject_id
     WHERE o.id = $1`,
    [offeringId],
  );
  if (!result.rows[0]) throw new TenantAccessError('OFFERING_NOT_FOUND', 'offering not found');
  const row = result.rows[0] as Record<string, unknown>;
  return {
    id: String(row.id),
    classGroupId: String(row.class_group_id),
    subjectId: String(row.subject_id),
    academicYearId: String(row.academic_year_id),
    className: String(row.class_name),
    yearName: String(row.year_name),
    subjectCode: String(row.subject_code),
    subjectName: String(row.subject_name),
  };
}

type EligibleAssessment = {
  id: string;
  title: string;
  assessmentType: string;
  status: string;
  maxScore: number;
  weight: number | null;
};

async function eligibleAssessments(
  client: PoolClient,
  offeringId: string,
  termId: string,
): Promise<EligibleAssessment[]> {
  const result = await client.query(
    `SELECT a.id, a.title, a.assessment_type, a.status, a.max_score, a.weight
     FROM assessment_definitions a
     WHERE a.class_subject_offering_id = $1
       AND a.academic_term_id = $2
       AND a.status IN ('open', 'closed')
     ORDER BY a.created_at ASC`,
    [offeringId, termId],
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    assessmentType: String(r.assessment_type),
    status: String(r.status),
    maxScore: asNumber(r.max_score),
    weight: r.weight == null ? null : asNumber(r.weight),
  }));
}

function buildLines(
  assessments: EligibleAssessment[],
  scores: Map<string, number>,
): ResultAssessmentLine[] {
  return assessments.map((a) => {
    const has = scores.has(a.id);
    const score = has ? scores.get(a.id)! : null;
    return {
      assessmentId: a.id,
      title: a.title,
      assessmentType: a.assessmentType,
      status: a.status,
      maxScore: a.maxScore,
      weight: a.weight,
      score,
      missing: score == null,
    };
  });
}

/** School-local weighted percent from assessment `weight`. Not a WAEC/ministry formula. */
export function weightedAssessmentTotal(lines: ResultAssessmentLine[]): {
  termTotal: number | null;
  usedWeights: boolean;
} {
  const weighted = lines.filter((l) => l.weight != null && Number(l.weight) > 0);
  if (weighted.length === 0) return { termTotal: null, usedWeights: false };
  if (weighted.some((l) => l.missing || l.score == null || !(l.maxScore > 0))) {
    return { termTotal: null, usedWeights: true };
  }
  const sumW = weighted.reduce((s, l) => s + Number(l.weight), 0);
  if (!(sumW > 0)) return { termTotal: null, usedWeights: true };
  let earned = 0;
  for (const l of weighted) {
    earned += (Number(l.score) / l.maxScore) * (Number(l.weight) / sumW) * 100;
  }
  return { termTotal: Math.round(earned * 100) / 100, usedWeights: true };
}

async function gradeForPercent(
  client: PoolClient,
  percent: number | null,
): Promise<string | null> {
  if (percent == null) return null;
  const set = await getCurrentGradeBoundarySet(client);
  if (!set?.bands.length) return null;
  return letterForPercent(
    percent,
    set.bands.map((b) => ({
      gradeLabel: b.gradeLabel,
      minScore: b.minScore,
      maxScore: b.maxScore,
    })),
  );
}

export function summarizeLines(lines: ResultAssessmentLine[]): {
  completeness: 'complete' | 'incomplete';
  missingCount: number;
  enteredCount: number;
  assessmentCount: number;
} {
  const assessmentCount = lines.length;
  const enteredCount = lines.filter((l) => !l.missing).length;
  const missingCount = lines.filter((l) => l.missing).length;
  const completeness = assessmentCount > 0 && missingCount === 0 ? 'complete' : 'incomplete';
  return { completeness, missingCount, enteredCount, assessmentCount };
}

async function scoresForStudent(
  client: PoolClient,
  studentId: string,
  assessmentIds: string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (assessmentIds.length === 0) return map;
  const result = await client.query(
    `SELECT assessment_id, score FROM assessment_scores
     WHERE student_id = $1 AND assessment_id = ANY($2::uuid[])`,
    [studentId, assessmentIds],
  );
  for (const row of result.rows) {
    map.set(String(row.assessment_id), asNumber(row.score));
  }
  return map;
}

async function loadSnapshot(client: PoolClient, snapshotId: string): Promise<ResultSnapshot> {
  const result = await client.query(`SELECT * FROM result_snapshots WHERE id = $1`, [snapshotId]);
  if (!result.rows[0]) throw new TenantAccessError('RESULT_NOT_FOUND', 'result snapshot not found');
  return mapSnapshot(result.rows[0] as Record<string, unknown>);
}

export async function getResultSnapshot(
  client: PoolClient,
  accountId: string,
  snapshotId: string,
): Promise<ResultSnapshot> {
  const snapshot = await loadSnapshot(client, snapshotId);
  const term = await getAcademicTerm(client, snapshot.academicTermId);
  await assertCanManageOfferingAssessments(
    client,
    accountId,
    snapshot.classSubjectOfferingId,
    term.startsOn,
  );
  return snapshot;
}

export async function listResultHistory(
  client: PoolClient,
  accountId: string,
  snapshotId: string,
): Promise<ResultSnapshot[]> {
  const current = await getResultSnapshot(client, accountId, snapshotId);
  const result = await client.query(
    `SELECT * FROM result_snapshots
     WHERE student_id = $1 AND class_subject_offering_id = $2 AND academic_term_id = $3
     ORDER BY version_no ASC`,
    [current.studentId, current.classSubjectOfferingId, current.academicTermId],
  );
  return result.rows.map((r) => mapSnapshot(r as Record<string, unknown>));
}

export async function previewOfferingTermResults(
  client: PoolClient,
  accountId: string,
  offeringId: string,
  academicTermId: string,
): Promise<{
  offering: Awaited<ReturnType<typeof loadOffering>>;
  term: Awaited<ReturnType<typeof getAcademicTerm>>;
  policyId: string;
  policyApproval: string;
  aggregatesAvailable: boolean;
  pupils: ResultPreviewRow[];
}> {
  await assertResultActor(client, accountId);
  const offering = await loadOffering(client, offeringId);
  const term = await getAcademicTerm(client, academicTermId);
  if (term.academicYearId !== offering.academicYearId) {
    throw new TenantAccessError('RESULT_PERIOD_MISMATCH', 'term is not in the offering year');
  }
  await assertCanManageOfferingAssessments(client, accountId, offering.id, term.startsOn);
  const assessments = await eligibleAssessments(client, offering.id, term.id);
  const pupils = await listEligiblePupils(
    client,
    offering.classGroupId,
    term.startsOn,
    term.endsOn,
  );
  const current = await client.query(
    `SELECT DISTINCT ON (student_id) *
     FROM result_snapshots
     WHERE class_subject_offering_id = $1 AND academic_term_id = $2 AND status <> 'superseded'
     ORDER BY student_id, version_no DESC`,
    [offering.id, term.id],
  );
  const currentByStudent = new Map(
    current.rows.map((r) => [String(r.student_id), mapSnapshot(r as Record<string, unknown>)]),
  );
  const rows: ResultPreviewRow[] = [];
  for (const p of pupils) {
    const scores = await scoresForStudent(
      client,
      p.studentId,
      assessments.map((a) => a.id),
    );
    const lines = buildLines(assessments, scores);
    const summary = summarizeLines(lines);
    rows.push({
      studentId: p.studentId,
      enrolmentId: p.enrolmentId,
      admissionNumber: p.admissionNumber,
      givenName: p.givenName,
      familyName: p.familyName,
      ...summary,
      currentSnapshot: currentByStudent.get(p.studentId) ?? null,
    });
  }
  return {
    offering,
    term,
    policyId: RESULT_POLICY_ID,
    policyApproval: RESULT_POLICY_APPROVAL,
    aggregatesAvailable: assessments.some((a) => a.weight != null && a.weight > 0),
    pupils: rows,
  };
}

async function persistDraft(
  client: PoolClient,
  accountId: string,
  offering: Awaited<ReturnType<typeof loadOffering>>,
  term: Awaited<ReturnType<typeof getAcademicTerm>>,
  pupil: {
    studentId: string;
    enrolmentId: string;
    admissionNumber: string;
    givenName: string;
    familyName: string;
  },
  assessments: EligibleAssessment[],
  supersedesId: string | null,
  reason: string | null,
): Promise<ResultSnapshot> {
  const scores = await scoresForStudent(
    client,
    pupil.studentId,
    assessments.map((a) => a.id),
  );
  const lines = buildLines(assessments, scores);
  const summary = summarizeLines(lines);
  const weighted = weightedAssessmentTotal(lines);
  const gradeLabel = await gradeForPercent(client, weighted.termTotal);
  const existingComment = await client.query<{ comment_text: string | null }>(
    `SELECT comment_text FROM result_snapshots
     WHERE student_id = $1 AND class_subject_offering_id = $2 AND academic_term_id = $3
       AND status = 'draft'`,
    [pupil.studentId, offering.id, term.id],
  );
  const commentText = existingComment.rows[0]?.comment_text
    ? String(existingComment.rows[0].comment_text)
    : null;
  const payload: ResultPayload = {
    policyId: RESULT_POLICY_ID,
    policyApproval: RESULT_POLICY_APPROVAL,
    aggregatesAvailable: weighted.usedWeights && weighted.termTotal != null,
    termTotal: weighted.termTotal,
    gradeLabel,
    commentText,
    student: {
      id: pupil.studentId,
      admissionNumber: pupil.admissionNumber,
      givenName: pupil.givenName,
      familyName: pupil.familyName,
    },
    enrolment: {
      id: pupil.enrolmentId,
      classGroupId: offering.classGroupId,
      className: offering.className,
    },
    offering: {
      id: offering.id,
      subjectId: offering.subjectId,
      subjectCode: offering.subjectCode,
      subjectName: offering.subjectName,
    },
    academicYear: { id: offering.academicYearId, name: offering.yearName },
    academicTerm: {
      id: term.id,
      name: term.name,
      startsOn: term.startsOn,
      endsOn: term.endsOn,
    },
    assessments: lines,
  };

  const existingDraft = await client.query(
    `SELECT id FROM result_snapshots
     WHERE student_id = $1 AND class_subject_offering_id = $2 AND academic_term_id = $3
       AND status = 'draft'`,
    [pupil.studentId, offering.id, term.id],
  );
  if (existingDraft.rows[0]) {
    const draftId = String(existingDraft.rows[0].id);
    await client.query(
      `UPDATE result_snapshots
       SET enrolment_id = $2, completeness = $3, missing_count = $4, entered_count = $5,
           assessment_count = $6, term_total = $7, grade_label = $8, payload = $9::jsonb,
           generated_by = $10, generated_at = now(),
           supersedes_id = COALESCE($11, supersedes_id),
           supersede_reason = COALESCE($12, supersede_reason)
       WHERE id = $1 AND status = 'draft'`,
      [
        draftId,
        pupil.enrolmentId,
        summary.completeness,
        summary.missingCount,
        summary.enteredCount,
        summary.assessmentCount,
        weighted.termTotal,
        gradeLabel,
        JSON.stringify(payload),
        accountId,
        supersedesId,
        reason,
      ],
    );
    return loadSnapshot(client, draftId);
  }

  const maxVer = await client.query(
    `SELECT COALESCE(MAX(version_no), 0)::int AS v FROM result_snapshots
     WHERE student_id = $1 AND class_subject_offering_id = $2 AND academic_term_id = $3`,
    [pupil.studentId, offering.id, term.id],
  );
  const versionNo = Number(maxVer.rows[0]?.v ?? 0) + 1;
  const id = newId();
  await client.query(
    `INSERT INTO result_snapshots (
       id, student_id, enrolment_id, class_group_id, class_subject_offering_id,
       academic_year_id, academic_term_id, version_no, status, policy_id,
       completeness, missing_count, entered_count, assessment_count,
       term_total, grade_label, comment_text, payload, generated_by, supersedes_id, supersede_reason
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,'draft',$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20
     )`,
    [
      id,
      pupil.studentId,
      pupil.enrolmentId,
      offering.classGroupId,
      offering.id,
      offering.academicYearId,
      term.id,
      versionNo,
      RESULT_POLICY_ID,
      summary.completeness,
      summary.missingCount,
      summary.enteredCount,
      summary.assessmentCount,
      weighted.termTotal,
      gradeLabel,
      commentText,
      JSON.stringify(payload),
      accountId,
      supersedesId,
      reason,
    ],
  );
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'result.drafted','result_snapshots',$3,$4)`,
    [newId(), accountId, id, `Drafted result v${versionNo}`],
  );
  return loadSnapshot(client, id);
}

export async function generateResultDrafts(
  client: PoolClient,
  accountId: string,
  input: { classSubjectOfferingId: string; academicTermId: string },
): Promise<ResultSnapshot[]> {
  await assertResultActor(client, accountId);
  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `${input.classSubjectOfferingId}:${input.academicTermId}`,
    ]);
    const offering = await loadOffering(client, input.classSubjectOfferingId);
    const term = await getAcademicTerm(client, input.academicTermId);
    if (term.academicYearId !== offering.academicYearId) {
      throw new TenantAccessError('RESULT_PERIOD_MISMATCH', 'term is not in the offering year');
    }
    await assertCanManageOfferingAssessments(client, accountId, offering.id, term.startsOn);
    const assessments = await eligibleAssessments(client, offering.id, term.id);
    const pupils = await listEligiblePupils(
      client,
      offering.classGroupId,
      term.startsOn,
      term.endsOn,
    );
    if (pupils.length === 0) {
      throw new TenantAccessError(
        'RESULT_NO_PUPILS',
        'no enrolled students for this class and term',
      );
    }
    const created: ResultSnapshot[] = [];
    for (const p of pupils) {
      created.push(
        await persistDraft(client, accountId, offering, term, p, assessments, null, null),
      );
    }
    await client.query('COMMIT');
    return created;
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('RESULT_SAVE_FAILED', 'Result draft generation rolled back');
  }
}

export async function finalizeResultSnapshot(
  client: PoolClient,
  accountId: string,
  snapshotId: string,
): Promise<ResultSnapshot> {
  await assertCanApprove(client, accountId);
  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [snapshotId]);
    const snapshot = await loadSnapshot(client, snapshotId);
    const term = await getAcademicTerm(client, snapshot.academicTermId);
    await assertCanManageOfferingAssessments(
      client,
      accountId,
      snapshot.classSubjectOfferingId,
      term.startsOn,
    );
    if (snapshot.status !== 'draft') {
      throw new TenantAccessError('RESULT_STATUS_INVALID', 'only drafts can be finalized');
    }
    if (snapshot.completeness !== 'complete') {
      throw new TenantAccessError(
        'RESULT_INCOMPLETE',
        'cannot finalize while assessment scores are missing',
      );
    }
    await client.query(
      `UPDATE result_snapshots
       SET status = 'finalized', finalized_by = $2, finalized_at = now()
       WHERE id = $1 AND status = 'draft'`,
      [snapshotId, accountId],
    );
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'result.finalized','result_snapshots',$3,'Finalized result snapshot')`,
      [newId(), accountId, snapshotId],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('RESULT_SAVE_FAILED', 'Finalize rolled back');
  }
  return loadSnapshot(client, snapshotId);
}

export async function publishResultSnapshot(
  client: PoolClient,
  accountId: string,
  snapshotId: string,
): Promise<ResultSnapshot> {
  await assertCanApprove(client, accountId);
  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [snapshotId]);
    const snapshot = await loadSnapshot(client, snapshotId);
    const term = await getAcademicTerm(client, snapshot.academicTermId);
    await assertCanManageOfferingAssessments(
      client,
      accountId,
      snapshot.classSubjectOfferingId,
      term.startsOn,
    );
    if (snapshot.status !== 'finalized') {
      throw new TenantAccessError(
        'RESULT_STATUS_INVALID',
        'only finalized snapshots can be published',
      );
    }
    if (snapshot.completeness !== 'complete') {
      throw new TenantAccessError('RESULT_INCOMPLETE', 'cannot publish an incomplete snapshot');
    }
    await client.query(
      `UPDATE result_snapshots
       SET status = 'published', published_by = $2, published_at = now()
       WHERE id = $1 AND status = 'finalized'`,
      [snapshotId, accountId],
    );
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'result.published','result_snapshots',$3,'Published result snapshot')`,
      [newId(), accountId, snapshotId],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('RESULT_SAVE_FAILED', 'Publish rolled back');
  }
  return loadSnapshot(client, snapshotId);
}

export async function supersedeResultSnapshot(
  client: PoolClient,
  accountId: string,
  snapshotId: string,
  reason: string,
): Promise<ResultSnapshot> {
  await assertCanApprove(client, accountId);
  const trimmed = reason.trim();
  if (trimmed.length < 3) {
    throw new TenantAccessError('RESULT_REASON_REQUIRED', 'a correction reason is required');
  }
  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [snapshotId]);
    const snapshot = await loadSnapshot(client, snapshotId);
    const term = await getAcademicTerm(client, snapshot.academicTermId);
    await assertCanManageOfferingAssessments(
      client,
      accountId,
      snapshot.classSubjectOfferingId,
      term.startsOn,
    );
    if (snapshot.status !== 'finalized' && snapshot.status !== 'published') {
      throw new TenantAccessError(
        'RESULT_STATUS_INVALID',
        'only finalized or published snapshots can be superseded',
      );
    }
    const offering = await loadOffering(client, snapshot.classSubjectOfferingId);
    const assessments = await eligibleAssessments(client, offering.id, term.id);
    const pupils = await listEligiblePupils(
      client,
      offering.classGroupId,
      term.startsOn,
      term.endsOn,
    );
    const pupil = pupils.find((p) => p.studentId === snapshot.studentId);
    if (!pupil) {
      throw new TenantAccessError(
        'RESULT_NOT_ENROLLED',
        'student is not enrolled in this class for the term',
      );
    }
    const next = await persistDraft(
      client,
      accountId,
      offering,
      term,
      pupil,
      assessments,
      snapshot.id,
      trimmed,
    );
    await client.query(
      `UPDATE result_snapshots
       SET status = 'superseded', superseded_by = $2
       WHERE id = $1 AND status IN ('finalized', 'published')`,
      [snapshot.id, next.id],
    );
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'result.superseded','result_snapshots',$3,$4)`,
      [newId(), accountId, snapshot.id, `Superseded by ${next.id}`],
    );
    await client.query('COMMIT');
    return loadSnapshot(client, next.id);
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('RESULT_SAVE_FAILED', 'Supersede rolled back');
  }
}

export async function setResultComment(
  client: PoolClient,
  accountId: string,
  snapshotId: string,
  commentTextRaw: string,
): Promise<ResultSnapshot> {
  const snapshot = await getResultSnapshot(client, accountId, snapshotId);
  if (snapshot.status !== 'draft') {
    throw new TenantAccessError('RESULT_STATUS_INVALID', 'comments can only be saved on drafts');
  }
  const commentText = String(commentTextRaw ?? '').trim().slice(0, 2000) || null;
  const payload: ResultPayload = { ...snapshot.payload, commentText };
  await client.query(
    `UPDATE result_snapshots
     SET comment_text = $2, payload = $3::jsonb
     WHERE id = $1 AND status = 'draft'`,
    [snapshotId, commentText, JSON.stringify(payload)],
  );
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'result.comment','result_snapshots',$3,'Saved result comment')`,
    [newId(), accountId, snapshotId],
  );
  return loadSnapshot(client, snapshotId);
}

export type StudentTranscript = {
  id: string;
  studentId: string;
  academicYearId: string;
  versionNo: number;
  commentText: string | null;
  payload: Record<string, unknown>;
  issuedAt: string;
};

function mapTranscript(r: Record<string, unknown>): StudentTranscript {
  return {
    id: String(r.id),
    studentId: String(r.student_id),
    academicYearId: String(r.academic_year_id),
    versionNo: Number(r.version_no),
    commentText: r.comment_text == null ? null : String(r.comment_text),
    payload: r.payload as Record<string, unknown>,
    issuedAt: new Date(r.issued_at as string).toISOString(),
  };
}

function simplePdfBytes(title: string, lines: string[]): Buffer {
  const content = [`BT /F1 12 Tf 50 780 Td (${pdfEscape(title.slice(0, 90))}) Tj 0 -16 Td /F1 9 Tf`];
  for (const line of lines.slice(0, 52)) {
    content.push(`0 -12 Td (${pdfEscape(line.slice(0, 110))}) Tj`);
  }
  content.push('ET');
  const stream = content.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];
  let offset = 9;
  const xref = ['0000000000 65535 f '];
  const chunks = ['%PDF-1.4\n'];
  for (const obj of objects) {
    xref.push(`${String(offset).padStart(10, '0')} 00000 n `);
    chunks.push(`${obj}\n`);
    offset += Buffer.byteLength(`${obj}\n`);
  }
  const xrefStart = offset;
  chunks.push(`xref\n0 ${objects.length + 1}\n${xref.join('\n')}\n`);
  chunks.push(
    `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

function pdfEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export async function issueStudentTranscript(
  client: PoolClient,
  accountId: string,
  input: { studentId: string; academicYearId: string; commentText?: string | null },
): Promise<StudentTranscript> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
  const studentId = String(input.studentId ?? '').trim();
  const academicYearId = String(input.academicYearId ?? '').trim();
  const student = await client.query(
    `SELECT id, given_name, family_name, admission_number FROM student_profiles WHERE id = $1`,
    [studentId],
  );
  if (!student.rows[0]) throw new TenantAccessError('STUDENT_NOT_FOUND', 'student not found');
  const year = await client.query(`SELECT id, name FROM academic_years WHERE id = $1`, [
    academicYearId,
  ]);
  if (!year.rows[0]) throw new TenantAccessError('YEAR_NOT_FOUND', 'academic year not found');
  const published = await client.query(
    `SELECT r.id, r.term_total, r.grade_label, r.comment_text, r.payload, t.name AS term_name
     FROM result_snapshots r
     JOIN academic_terms t ON t.id = r.academic_term_id
     WHERE r.student_id = $1 AND r.academic_year_id = $2 AND r.status = 'published'
     ORDER BY t.starts_on ASC, r.published_at ASC`,
    [studentId, academicYearId],
  );
  if (published.rows.length === 0) {
    throw new TenantAccessError(
      'TRANSCRIPT_NO_RESULTS',
      'no published subject snapshots for this student and year',
    );
  }
  const template = await getActiveDocumentTemplate(client, 'transcript');
  const letterhead = await getActiveDocumentTemplate(client, 'letterhead');
  const commentText = input.commentText == null ? null : String(input.commentText).trim().slice(0, 2000) || null;
  const payload = {
    policyId: RESULT_POLICY_ID,
    policyApproval: RESULT_POLICY_APPROVAL,
    student: {
      id: studentId,
      givenName: String(student.rows[0].given_name),
      familyName: String(student.rows[0].family_name),
      admissionNumber: String(student.rows[0].admission_number),
    },
    academicYear: { id: academicYearId, name: String(year.rows[0].name) },
    commentText,
    subjects: published.rows.map((r) => {
      const p = r.payload as ResultPayload;
      return {
        snapshotId: String(r.id),
        termName: String(r.term_name),
        subjectCode: p.offering.subjectCode,
        subjectName: p.offering.subjectName,
        termTotal: r.term_total == null ? p.termTotal : asNumber(r.term_total),
        gradeLabel: r.grade_label == null ? p.gradeLabel : String(r.grade_label),
        commentText: r.comment_text == null ? p.commentText : String(r.comment_text),
      };
    }),
  };
  const maxVer = await client.query(
    `SELECT COALESCE(MAX(version_no), 0)::int AS v FROM student_transcripts
     WHERE student_id = $1 AND academic_year_id = $2`,
    [studentId, academicYearId],
  );
  const versionNo = Number(maxVer.rows[0]?.v ?? 0) + 1;
  const id = newId();
  await client.query(
    `INSERT INTO student_transcripts
       (id, student_id, academic_year_id, template_id, version_no, comment_text, payload, issued_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
    [
      id,
      studentId,
      academicYearId,
      template?.id ?? letterhead?.id ?? null,
      versionNo,
      commentText,
      JSON.stringify(payload),
      accountId,
    ],
  );
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'result.transcript.issue','student_transcript',$3,$4)`,
    [newId(), accountId, id, `Issued transcript v${versionNo}`],
  );
  const row = await client.query(`SELECT * FROM student_transcripts WHERE id = $1`, [id]);
  return mapTranscript(row.rows[0] as Record<string, unknown>);
}

export async function getStudentTranscript(
  client: PoolClient,
  accountId: string,
  transcriptId: string,
): Promise<StudentTranscript> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
  const row = await client.query(`SELECT * FROM student_transcripts WHERE id = $1`, [transcriptId]);
  if (!row.rows[0]) throw new TenantAccessError('TRANSCRIPT_NOT_FOUND', 'transcript not found');
  return mapTranscript(row.rows[0] as Record<string, unknown>);
}

export async function studentTranscriptPdf(
  client: PoolClient,
  accountId: string,
  transcriptId: string,
): Promise<{ bytes: Buffer; filename: string }> {
  const transcript = await getStudentTranscript(client, accountId, transcriptId);
  const letterhead = await getActiveDocumentTemplate(client, 'letterhead');
  const tmpl = await getActiveDocumentTemplate(client, 'transcript');
  const p = transcript.payload;
  const student = p.student as { givenName?: string; familyName?: string; admissionNumber?: string };
  const year = p.academicYear as { name?: string };
  const lines: string[] = [];
  if (letterhead?.headerText) lines.push(letterhead.headerText, '');
  if (tmpl?.headerText) lines.push(tmpl.headerText, '');
  lines.push(
    `${student.familyName ?? ''} ${student.givenName ?? ''}  ${student.admissionNumber ?? ''}`,
    String(year.name ?? ''),
    '',
  );
  const subjects = Array.isArray(p.subjects) ? p.subjects : [];
  for (const row of subjects) {
    if (!row || typeof row !== 'object') continue;
    const s = row as Record<string, unknown>;
    lines.push(
      `${String(s.termName ?? '')}  ${String(s.subjectCode ?? '')} ${String(s.subjectName ?? '')}  ${s.termTotal ?? '—'}  ${String(s.gradeLabel ?? '—')}`,
    );
  }
  const comment = transcript.commentText || tmpl?.bodyText || '';
  if (comment) lines.push('', comment);
  if (tmpl?.footerText) lines.push('', tmpl.footerText);
  if (letterhead?.footerText) lines.push(letterhead.footerText);
  lines.push('', 'School-local transcript. Not an official ministry or examination-body certificate.');
  return {
    bytes: simplePdfBytes('MySkolOS transcript', lines),
    filename: `transcript-${student.admissionNumber ?? transcript.id}.pdf`,
  };
}
