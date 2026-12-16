export type StaffDirectoryRow = {
  status: string;
  roleId: string;
};

/** Counts from the directory rows already loaded. Not a second staff list. */
export function staffDirectorySummary(rows: StaffDirectoryRow[]) {
  const count = (status: string) => rows.filter((row) => row.status === status).length;
  const teaching = rows.filter((row) => row.roleId === 'teacher' && row.status !== 'hr_only').length;
  return {
    total: rows.length,
    active: count('active'),
    invited: count('invited'),
    inactive: count('inactive'),
    suspended: count('suspended'),
    hrOnly: count('hr_only'),
    teaching,
    nonTeaching: rows.length - teaching - count('hr_only'),
  };
}
