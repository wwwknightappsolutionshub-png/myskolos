/** About Me classroom cards belong to teachers/admins, not operational staff. */
const CLASSROOM_ROLES = new Set(['school_admin', 'teacher']);

const OPS_WITHOUT_CLASSROOM = new Set([
  'health_officer',
  'librarian',
  'driver',
  'bus_coordinator',
  'bursar',
  'accounts',
  'storekeeper',
  'house_master',
]);

export function showClassroomAboutCards(roles: string[]): boolean {
  if (roles.some((r) => CLASSROOM_ROLES.has(r))) return true;
  return !roles.some((r) => OPS_WITHOUT_CLASSROOM.has(r));
}

export function aboutMePurpose(roles: string[]): string {
  if (roles.includes('school_admin')) {
    return 'Your school administrator identity on this host.';
  }
  if (roles.includes('teacher')) {
    return 'Your staff identity, form class and teaching assignments on this school host.';
  }
  if (roles.includes('health_officer')) {
    return 'Your clinic identity on this school host — health files and sickbay, not classroom teaching.';
  }
  if (roles.includes('librarian')) {
    return 'Your library staff identity on this school host — catalogue and loans, not classroom teaching.';
  }
  if (roles.includes('driver')) {
    return 'Your transport staff identity on this school host — vehicles, routes and clock-in.';
  }
  if (roles.includes('bus_coordinator')) {
    return 'Your transport coordinator identity on this school host — vehicles, routes and attendants.';
  }
  if (roles.includes('bursar')) {
    return 'Your bursar identity on this school host — fees and collections, not classroom teaching.';
  }
  if (roles.includes('accounts')) {
    return 'Your accounts identity on this school host — ledger and posted finance, not classroom teaching.';
  }
  if (roles.includes('storekeeper')) {
    return 'Your store identity on this school host — stock and issues, not classroom teaching.';
  }
  if (roles.includes('house_master')) {
    return 'Your house-master identity on this school host — hostels and boarders.';
  }
  return 'Your staff identity on this school host.';
}

export function staffHomePurpose(roles: string[]): string {
  if (roles.includes('school_admin')) {
    return 'Operational snapshot for this school host. Navigation is convenience only — every record is still authorised on the server.';
  }
  if (roles.includes('teacher')) {
    return 'Teaching and form-class tools for your assignments only.';
  }
  if (roles.includes('health_officer')) {
    return 'Clinic tools for this school host — sickbay, health files and PE excuses.';
  }
  if (roles.includes('librarian')) {
    return 'Library loans and catalogue for this school host.';
  }
  if (roles.includes('driver') || roles.includes('bus_coordinator')) {
    return 'Open a transport tool. Hostels and boarders stay off this role.';
  }
  if (roles.includes('bursar') || roles.includes('accounts')) {
    return 'Posted collections for this school host. Charts are not a bank statement.';
  }
  if (roles.includes('storekeeper')) {
    return 'Open a store tool. Transport, hostels, boarders, library and medics stay off this role.';
  }
  if (roles.includes('house_master')) {
    return 'Open a hostel tool. Transport stays off this role.';
  }
  return 'School-local session bound to this host.';
}

export function staffHomeKicker(roles: string[], schoolLabel: string): string {
  if (roles.includes('school_admin')) return `${schoolLabel} overview`;
  if (roles.includes('teacher')) return 'Teacher dashboard';
  if (roles.includes('health_officer')) return 'Clinic dashboard';
  if (roles.includes('librarian')) return 'Library dashboard';
  if (roles.includes('driver') || roles.includes('bus_coordinator')) return 'Transport dashboard';
  if (roles.includes('bursar') || roles.includes('accounts')) return 'Accounts dashboard';
  if (roles.includes('storekeeper')) return 'Store dashboard';
  if (roles.includes('house_master')) return 'Hostel dashboard';
  return `${schoolLabel} workspace`;
}
