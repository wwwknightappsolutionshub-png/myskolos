/** Role-desk helpers for school-local staff shells. Authorisation still belongs on the API. */

export function isStorekeeperDesk(roles: string[]): boolean {
  return (
    roles.includes('storekeeper') &&
    !roles.includes('school_admin') &&
    !roles.includes('teacher') &&
    !roles.includes('parent') &&
    !roles.includes('student')
  );
}

/** Storekeeper must not see hostel/transport/library/clinic surfaces (school_admin still may). */
export function storekeeperOffFacility(roles: string[]): boolean {
  return roles.includes('storekeeper') && !roles.includes('school_admin');
}
