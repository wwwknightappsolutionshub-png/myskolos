import type { PoolClient } from 'pg';
import { listCampuses, type Campus } from './campuses.js';
import { TenantAccessError } from './errors.js';

export type SchoolWorkspaceView = {
  schoolName: string;
  campuses: Campus[];
  multiBranch: boolean;
  workspaceCampusId: string | null;
  workspaceCampusName: string | null;
};

export async function getSchoolWorkspace(
  client: PoolClient,
  accountId: string,
  schoolName: string,
): Promise<SchoolWorkspaceView> {
  const campuses = (await listCampuses(client)).filter((c) => c.status === 'active');
  const row = await client.query(
    `SELECT workspace_campus_id FROM school_accounts WHERE id = $1`,
    [accountId],
  );
  const workspaceCampusId = row.rows[0]?.workspace_campus_id
    ? String(row.rows[0].workspace_campus_id)
    : null;
  let workspaceCampusName: string | null = null;
  if (workspaceCampusId) {
    const match = campuses.find((c) => c.id === workspaceCampusId);
    workspaceCampusName = match?.name ?? null;
    if (!match) {
      return {
        schoolName,
        campuses,
        multiBranch: campuses.length > 1,
        workspaceCampusId: null,
        workspaceCampusName: null,
      };
    }
  }
  return {
    schoolName,
    campuses,
    multiBranch: campuses.length > 1,
    workspaceCampusId,
    workspaceCampusName,
  };
}

export async function setSchoolWorkspaceCampus(
  client: PoolClient,
  accountId: string,
  campusId: string | null,
): Promise<SchoolWorkspaceView> {
  if (campusId) {
    const campus = await client.query(`SELECT id, status FROM campuses WHERE id = $1`, [campusId]);
    if (!campus.rows[0]) throw new TenantAccessError('CAMPUS_NOT_FOUND', 'Unknown campus');
    if (String(campus.rows[0].status) !== 'active') {
      throw new TenantAccessError('CAMPUS_INACTIVE', 'Campus is not active');
    }
  }
  await client.query(
    `UPDATE school_accounts SET workspace_campus_id = $2 WHERE id = $1`,
    [accountId, campusId],
  );
  const profile = await client.query(`SELECT display_name FROM school_profile WHERE id = 1`);
  const schoolName = String(profile.rows[0]?.display_name ?? 'School');
  return getSchoolWorkspace(client, accountId, schoolName);
}