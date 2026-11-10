import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { compareClassLadderNames, getAcademicTerm, listClassSubjectOfferings } from './academics.js';
import { accountHasRole } from './school-setup.js';
import {
  assertCanManageOfferingAssessments,
  listActiveTeachingOfferingIds,
} from './assignments.js';

export const ASSESSMENT_TYPES = ['classwork', 'test', 'exam', 'other'] as const;
export type AssessmentType = (typeof ASSESSMENT_TYPES)[number];
export const ASSESSMENT_STATUSES = ['draft', 'open', 'closed'] as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];

export interface AssessmentOffering {
  id: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  academicYearId: string;
  academicYearName: string;
}

export interface AssessmentDefinition {
  id: string;
  classSubjectOfferingId: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  academicYearId: string;
  academicYearName: string;
  academicTermId: string;
  academicTermName: string;
  title: string;
  assessmentType: AssessmentType;
  maxScore: number;
  weight: number | null;
  status: AssessmentStatus;
  dueOn: string | null;
}

export interface AssessmentPupil {
  studentId: string;
  enrolmentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  score: number | null;
  recordedAt: string | null;
}

export interface AssessmentScorebook {
  assessment: AssessmentDefinition;
  pupils: AssessmentPupil[];
  entered: number;
  missing: number;
}

function isoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function asNumber(value: unknown): number {
  return Number(value);
}

function mapAssessment(r: Record<string, unknown>): AssessmentDefinition {
  return {
    id: String(r.id),
    classSubjectOfferingId: String(r.class_subject_offering_id),
    classGroupId: String(r.class_group_id),
    className: String(r.class_name),
    subjectId: String(r.subject_id),
    subjectCode: String(r.subject_code),
    subjectName: String(r.subject_name),
    academicYearId: String(r.academic_year_id),
    academicYearName: String(r.year_name),
    academicTermId: String(r.academic_term_id),
    academicTermName: String(r.term_name),
    title: String(r.title),
    assessmentType: r.assessment_type as AssessmentType,
    maxScore: asNumber(r.max_score),
    weight: r.weight == null ? null : asNumber(r.weight),
    status: r.status as AssessmentStatus,
    dueOn: r.due_on ? isoDate(r.due_on as Date | string) : null,
  };
}

const ASSESSMENT_SELECT = `SELECT a.id, a.class_subject_offering_id, a.academic_year_id, a.academic_term_id,
        a.title, a.assessment_type, a.max_score, a.weight, a.status, a.due_on,
        o.class_group_id, o.subject_id,
        c.name AS class_name, y.name AS year_name, t.name AS term_name,
        s.code AS subject_code, s.name AS subject_name
     FROM assessment_definitions a
     JOIN class_subject_offerings o ON o.id = a.class_subject_offering_id
     JOIN class_groups c ON c.id = o.class_group_id
     JOIN subjects s ON s.id = o.subject_id
     JOIN academic_years y ON y.id = a.academic_year_id
     JOIN academic_terms t ON t.id = a.academic_term_id`;

async function loadOfferingContext(client: PoolClient, offeringId: string) {
  const result = await client.query(
    `SELECT o.id, o.class_group_id, o.subject_id, o.academic_year_id,
            c.name AS class_name, y.name AS year_name, y.starts_on, y.ends_on,
            s.code AS subject_code, s.name AS subject_name, s.active
     FROM class_subject_offerings o
     JOIN class_groups c ON c.id = o.class_group_id
     JOIN academic_years y ON y.id = o.academic_year_id
     JOIN subjects s ON s.id = o.subject_id
     WHERE o.id = $1`,
    [offeringId],
  );
  if (!result.rows[0]) throw new TenantAccessError('OFFERING_NOT_FOUND', 'offering not found');
  const row = result.rows[0];
  return {
    id: String(row.id),
    classGroupId: String(row.class_group_id),
    subjectId: String(row.subject_id),
    academicYearId: String(row.academic_year_id),
    className: String(row.class_name),
    yearName: String(row.year_name),
    yearStarts: isoDate(row.starts_on),
    yearEnds: isoDate(row.ends_on),
    subjectActive: Boolean(row.active),
  };
}

export async function listAssessmentOfferings(
  client: PoolClient,
  accountId: string,
): Promise<AssessmentOffering[]> {
  const offerings = await listClassSubjectOfferings(client);
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const allowed = admin ? null : new Set(await listActiveTeachingOfferingIds(client, accountId));
  const classes = await client.query(`SELECT id, name FROM class_groups`);
  const subjects = await client.query(`SELECT id, code, name FROM subjects`);
  const years = await client.query(`SELECT id, name FROM academic_years`);
  const className = new Map(classes.rows.map((r) => [String(r.id), String(r.name)]));
  const subjectMap = new Map(
    subjects.rows.map((r) => [String(r.id), { code: String(r.code), name: String(r.name) }]),
  );
  const yearName = new Map(years.rows.map((r) => [String(r.id), String(r.name)]));
  return offerings
    .filter((o) => (allowed ? allowed.has(o.id) : true))
    .map((o) => ({
      id: o.id,
      classGroupId: o.classGroupId,
      className: className.get(o.classGroupId) ?? '',
      subjectId: o.subjectId,
      subjectCode: subjectMap.get(o.subjectId)?.code ?? '',
      subjectName: subjectMap.get(o.subjectId)?.name ?? '',
      academicYearId: o.academicYearId,
      academicYearName: yearName.get(o.academicYearId) ?? '',
    }))
    .sort(
      (a, b) =>
        compareClassLadderNames(a.className, b.className) ||
        a.subjectCode.localeCompare(b.subjectCode, 'en', { sensitivity: 'base' }),
    );
}

export async function listAssessments(
  client: PoolClient,
  accountId: string,
  filter?: { offeringId?: string; academicTermId?: string },
): Promise<AssessmentDefinition[]> {
  const clauses: string[] = [];
  const params: string[] = [];
  if (filter?.offeringId) {
    params.push(filter.offeringId);
    clauses.push(`a.class_subject_offering_id = $${params.length}`);
  }
  if (filter?.academicTermId) {
    params.push(filter.academicTermId);
    clauses.push(`a.academic_term_id = $${params.length}`);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  const result = await client.query(
    `${ASSESSMENT_SELECT}${where} ORDER BY a.created_at DESC`,
    params,
  );
  const rows = result.rows.map((r) => mapAssessment(r as Record<string, unknown>));
  if (await accountHasRole(client, accountId, 'school_admin')) return rows;
  const allowed = new Set(await listActiveTeachingOfferingIds(client, accountId));
  return rows.filter((a) => allowed.has(a.classSubjectOfferingId));
}

export async function getAssessment(
  client: PoolClient,
  assessmentId: string,
): Promise<AssessmentDefinition> {
  const result = await client.query(`${ASSESSMENT_SELECT} WHERE a.id = $1`, [assessmentId]);
  if (!result.rows[0]) throw new TenantAccessError('ASSESSMENT_NOT_FOUND', 'assessment not found');
  return mapAssessment(result.rows[0] as Record<string, unknown>);
}

export async function assertCanManageAssessment(
  client: PoolClient,
  accountId: string,
  assessmentId: string,
): Promise<AssessmentDefinition> {
  const assessment = await getAssessment(client, assessmentId);
  const term = await getAcademicTerm(client, assessment.academicTermId);
  await assertCanManageOfferingAssessments(
    client,
    accountId,
    assessment.classSubjectOfferingId,
    term.startsOn,
  );
  return assessment;
}

export async function createAssessment(
  client: PoolClient,
  accountId: string,
  input: {
    classSubjectOfferingId: string;
    academicTermId: string;
    title: string;
    assessmentType: string;
    maxScore: number;
    weight?: number | null | undefined;
    dueOn?: string | null | undefined;
    status?: AssessmentStatus | undefined;
  },
): Promise<AssessmentDefinition> {
  const title = input.title.trim();
  if (!title) throw new TenantAccessError('ASSESSMENT_INVALID', 'title is required');
  if (!ASSESSMENT_TYPES.includes(input.assessmentType as AssessmentType)) {
    throw new TenantAccessError('ASSESSMENT_TYPE_INVALID', 'invalid assessment type');
  }
  const maxScore = Number(input.maxScore);
  if (!Number.isFinite(maxScore) || maxScore <= 0) {
    throw new TenantAccessError('ASSESSMENT_MAX_INVALID', 'max score must be greater than zero');
  }
  const weight = input.weight == null ? null : Number(input.weight);
  if (weight != null && (!Number.isFinite(weight) || weight < 0 || weight > 100)) {
    throw new TenantAccessError('ASSESSMENT_WEIGHT_INVALID', 'weight must be between 0 and 100');
  }
  const status = input.status ?? 'draft';
  if (!ASSESSMENT_STATUSES.includes(status)) {
    throw new TenantAccessError('ASSESSMENT_STATUS_INVALID', 'invalid assessment status');
  }
  if (status === 'closed') {
    throw new TenantAccessError('ASSESSMENT_STATUS_INVALID', 'new assessments cannot start closed');
  }
  const offering = await loadOfferingContext(client, input.classSubjectOfferingId);
  if (!offering.subjectActive) {
    throw new TenantAccessError('SUBJECT_INACTIVE', 'subject is inactive');
  }
  const term = await getAcademicTerm(client, input.academicTermId);
  if (term.academicYearId !== offering.academicYearId) {
    throw new TenantAccessError('ASSESSMENT_PERIOD_MISMATCH', 'term is not in the offering year');
  }
  await assertCanManageOfferingAssessments(client, accountId, offering.id, term.startsOn);
  const dueOn = input.dueOn ? isoDate(input.dueOn) : null;
  if (dueOn && (dueOn < term.startsOn || dueOn > term.endsOn)) {
    throw new TenantAccessError('ASSESSMENT_DATE_INVALID', 'due date must fall inside the term');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO assessment_definitions (
         id, class_subject_offering_id, academic_year_id, academic_term_id,
         title, assessment_type, max_score, weight, status, due_on, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11)`,
      [
        id,
        offering.id,
        offering.academicYearId,
        term.id,
        title,
        input.assessmentType,
        maxScore,
        weight,
        status,
        dueOn,
        accountId,
      ],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError(
        'ASSESSMENT_DUPLICATE',
        'title already used for this offering and term',
      );
    }
    throw err;
  }
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'assessment.created','assessment_definitions',$3,$4)`,
    [newId(), accountId, id, `Created assessment ${title}`],
  );
  return getAssessment(client, id);
}

export async function updateAssessment(
  client: PoolClient,
  accountId: string,
  assessmentId: string,
  patch: {
    title?: string | undefined;
    maxScore?: number | undefined;
    weight?: number | null | undefined;
    dueOn?: string | null | undefined;
    status?: AssessmentStatus | undefined;
  },
): Promise<AssessmentDefinition> {
  const existing = await assertCanManageAssessment(client, accountId, assessmentId);
  if (existing.status === 'closed' && patch.status && patch.status !== 'closed') {
    throw new TenantAccessError('ASSESSMENT_CLOSED', 'closed assessments cannot reopen');
  }
  const title = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!title) throw new TenantAccessError('ASSESSMENT_INVALID', 'title is required');
  const maxScore = patch.maxScore !== undefined ? Number(patch.maxScore) : existing.maxScore;
  if (!Number.isFinite(maxScore) || maxScore <= 0) {
    throw new TenantAccessError('ASSESSMENT_MAX_INVALID', 'max score must be greater than zero');
  }
  const weight =
    patch.weight === undefined
      ? existing.weight
      : patch.weight == null
        ? null
        : Number(patch.weight);
  if (weight != null && (!Number.isFinite(weight) || weight < 0 || weight > 100)) {
    throw new TenantAccessError('ASSESSMENT_WEIGHT_INVALID', 'weight must be between 0 and 100');
  }
  const status = patch.status ?? existing.status;
  const term = await getAcademicTerm(client, existing.academicTermId);
  const dueOn =
    patch.dueOn === undefined ? existing.dueOn : patch.dueOn ? isoDate(patch.dueOn) : null;
  if (dueOn && (dueOn < term.startsOn || dueOn > term.endsOn)) {
    throw new TenantAccessError('ASSESSMENT_DATE_INVALID', 'due date must fall inside the term');
  }
  const high = await client.query(
    `SELECT MAX(score)::numeric AS m FROM assessment_scores WHERE assessment_id = $1`,
    [assessmentId],
  );
  const highest = high.rows[0]?.m == null ? 0 : Number(high.rows[0].m);
  if (highest > maxScore) {
    throw new TenantAccessError(
      'ASSESSMENT_MAX_INVALID',
      'max score cannot be below an already entered score',
    );
  }
  try {
    await client.query(
      `UPDATE assessment_definitions
       SET title = $2, max_score = $3, weight = $4, due_on = $5::date, status = $6, updated_at = now()
       WHERE id = $1`,
      [assessmentId, title, maxScore, weight, dueOn, status],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError(
        'ASSESSMENT_DUPLICATE',
        'title already used for this offering and term',
      );
    }
    throw err;
  }
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'assessment.updated','assessment_definitions',$3,'Updated assessment')`,
    [newId(), accountId, assessmentId],
  );
  return getAssessment(client, assessmentId);
}

export async function listEligiblePupils(
  client: PoolClient,
  classGroupId: string,
  termStarts: string,
  termEnds: string,
): Promise<Array<Omit<AssessmentPupil, 'score' | 'recordedAt'>>> {
  const result = await client.query(
    `SELECT e.id AS enrolment_id, s.id AS student_id, s.admission_number, s.given_name, s.family_name
     FROM student_enrolments e
     JOIN student_profiles s ON s.id = e.student_id
     WHERE e.class_group_id = $1
       AND e.status = 'enrolled'
       AND e.started_on <= $3::date
       AND (e.ended_on IS NULL OR e.ended_on >= $2::date)
     ORDER BY s.family_name ASC, s.given_name ASC`,
    [classGroupId, termStarts, termEnds],
  );
  return result.rows.map((r) => ({
    enrolmentId: String(r.enrolment_id),
    studentId: String(r.student_id),
    admissionNumber: String(r.admission_number),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
  }));
}

export async function getAssessmentScorebook(
  client: PoolClient,
  accountId: string,
  assessmentId: string,
): Promise<AssessmentScorebook> {
  const assessment = await assertCanManageAssessment(client, accountId, assessmentId);
  const term = await getAcademicTerm(client, assessment.academicTermId);
  const eligible = await listEligiblePupils(
    client,
    assessment.classGroupId,
    term.startsOn,
    term.endsOn,
  );
  const recs = await client.query(
    `SELECT student_id, score, updated_at FROM assessment_scores WHERE assessment_id = $1`,
    [assessmentId],
  );
  const marks = new Map<string, { score: number; updatedAt: string }>();
  for (const r of recs.rows) {
    marks.set(String(r.student_id), {
      score: asNumber(r.score),
      updatedAt: new Date(r.updated_at).toISOString(),
    });
  }
  const pupils: AssessmentPupil[] = eligible.map((e) => {
    const mark = marks.get(e.studentId);
    return {
      ...e,
      score: mark ? mark.score : null,
      recordedAt: mark?.updatedAt ?? null,
    };
  });
  return {
    assessment,
    pupils,
    entered: pupils.filter((p) => p.score != null).length,
    missing: pupils.filter((p) => p.score == null).length,
  };
}

export async function saveAssessmentScores(
  client: PoolClient,
  accountId: string,
  assessmentId: string,
  records: Array<{ studentId: string; score: number }>,
): Promise<AssessmentScorebook> {
  if (!Array.isArray(records) || records.length === 0) {
    throw new TenantAccessError('ASSESSMENT_SCORES_EMPTY', 'at least one score is required');
  }
  const seen = new Set<string>();
  const normalized = records.map((r) => {
    const studentId = String(r.studentId ?? '');
    if (!studentId || seen.has(studentId)) {
      throw new TenantAccessError('ASSESSMENT_SCORE_DUPLICATE', 'duplicate student in payload');
    }
    seen.add(studentId);
    const score = Number(r.score);
    if (!Number.isFinite(score)) {
      throw new TenantAccessError('ASSESSMENT_SCORE_INVALID', 'score must be numeric');
    }
    return { studentId, score };
  });

  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [assessmentId]);
    const assessment = await assertCanManageAssessment(client, accountId, assessmentId);
    const isAdmin = await accountHasRole(client, accountId, 'school_admin');
    if (assessment.status === 'closed' && !isAdmin) {
      throw new TenantAccessError('ASSESSMENT_CLOSED', 'closed assessments cannot accept scores');
    }
    if (assessment.status === 'draft') {
      throw new TenantAccessError(
        'ASSESSMENT_NOT_OPEN',
        'open the assessment before entering scores',
      );
    }
    const term = await getAcademicTerm(client, assessment.academicTermId);
    const eligible = await listEligiblePupils(
      client,
      assessment.classGroupId,
      term.startsOn,
      term.endsOn,
    );
    const byStudent = new Map(eligible.map((e) => [e.studentId, e]));
    for (const rec of normalized) {
      if (!byStudent.has(rec.studentId)) {
        throw new TenantAccessError(
          'ASSESSMENT_NOT_ENROLLED',
          'student is not enrolled in this class for the term',
        );
      }
      if (rec.score < 0 || rec.score > assessment.maxScore) {
        throw new TenantAccessError(
          'ASSESSMENT_SCORE_RANGE',
          'score must be between 0 and the assessment maximum',
        );
      }
    }
    for (const rec of normalized) {
      const enrolment = byStudent.get(rec.studentId)!;
      await client.query(
        `INSERT INTO assessment_scores (
           id, assessment_id, student_id, enrolment_id, score, recorded_by
         ) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (assessment_id, student_id) DO UPDATE
         SET previous_score = CASE
               WHEN assessment_scores.score IS DISTINCT FROM EXCLUDED.score
               THEN assessment_scores.score ELSE assessment_scores.previous_score END,
             corrected_by = CASE
               WHEN assessment_scores.score IS DISTINCT FROM EXCLUDED.score
               THEN EXCLUDED.recorded_by ELSE assessment_scores.corrected_by END,
             corrected_at = CASE
               WHEN assessment_scores.score IS DISTINCT FROM EXCLUDED.score
               THEN now() ELSE assessment_scores.corrected_at END,
             score = EXCLUDED.score,
             updated_at = now()`,
        [newId(), assessmentId, rec.studentId, enrolment.enrolmentId, rec.score, accountId],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('ASSESSMENT_SAVE_FAILED', 'Score save rolled back');
  }
  return getAssessmentScorebook(client, accountId, assessmentId);
}
