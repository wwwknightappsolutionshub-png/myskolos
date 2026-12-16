import type { PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { accountHasRole } from './school-setup.js';
import { TenantAccessError } from './errors.js';

export async function getStaffSatisfactionSummary(client: PoolClient, accountId: string) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (!admin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');

  const survey = await client.query(
    `SELECT id, title, opens_on, closes_on, status
     FROM staff_satisfaction_surveys
     WHERE status = 'open'
       AND opens_on <= CURRENT_DATE
       AND closes_on >= CURRENT_DATE
     ORDER BY opens_on DESC
     LIMIT 1`,
  );

  const aggregate = await client.query(
    `SELECT round(avg(r.rating)::numeric, 2) AS average,
            count(*)::int AS responses
     FROM staff_satisfaction_responses r`,
  );

  return {
    openSurvey: survey.rows[0]
      ? {
          id: String(survey.rows[0].id),
          title: String(survey.rows[0].title),
          opensOn: String(survey.rows[0].opens_on).slice(0, 10),
          closesOn: String(survey.rows[0].closes_on).slice(0, 10),
        }
      : null,
    averageRating:
      aggregate.rows[0]?.average == null ? null : Number(aggregate.rows[0].average),
    responseCount: Number(aggregate.rows[0]?.responses ?? 0),
  };
}

export async function submitStaffSatisfaction(
  client: PoolClient,
  accountId: string,
  input: { surveyId: string; rating: number; comment?: string },
) {
  const staff = await client.query(`SELECT id FROM staff_profiles WHERE account_id = $1 LIMIT 1`, [accountId]);
  if (!staff.rows[0]) throw new TenantAccessError('STAFF_PROFILE_REQUIRED', 'staff profile required');

  const survey = await client.query(
    `SELECT id FROM staff_satisfaction_surveys
     WHERE id = $1 AND status = 'open'
       AND opens_on <= CURRENT_DATE AND closes_on >= CURRENT_DATE`,
    [input.surveyId],
  );
  if (!survey.rows[0]) throw new TenantAccessError('SURVEY_CLOSED', 'survey not open');

  const rating = Math.trunc(input.rating);
  if (rating < 1 || rating > 5) throw new TenantAccessError('INVALID', 'rating must be 1–5');

  const id = randomUUID();
  await client.query(
    `INSERT INTO staff_satisfaction_responses (id, survey_id, staff_profile_id, rating, comment)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (survey_id, staff_profile_id) DO UPDATE SET
       rating = EXCLUDED.rating,
       comment = EXCLUDED.comment,
       submitted_at = now()`,
    [id, input.surveyId, String(staff.rows[0].id), rating, input.comment?.trim() ?? ''],
  );
  return { ok: true };
}

export async function ensureDefaultStaffSatisfactionSurvey(client: PoolClient, accountId: string) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (!admin) return;
  const exists = await client.query(`SELECT 1 FROM staff_satisfaction_surveys LIMIT 1`);
  if (exists.rowCount) return;
  const year = new Date().getUTCFullYear();
  await client.query(
    `INSERT INTO staff_satisfaction_surveys (id, title, opens_on, closes_on, status, created_by)
     VALUES ($1, $2, $3::date, $4::date, 'open', $5)`,
    [
      randomUUID(),
      `Staff pulse ${year}`,
      `${year}-01-01`,
      `${year}-12-31`,
      accountId,
    ],
  );
}