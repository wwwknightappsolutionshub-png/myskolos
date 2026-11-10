import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { inviteStaffMember } from './staff-invite.js';
import { createStaffProfile, staffProfileForAccount } from './staff.js';
import { upsertSourcedCalendarEvent } from './calendar.js';
import { createInAppNotification } from './messaging.js';
import { validateDocumentUpload } from './file-validation.js';
import { getFileScanner, scanAuthorizesAcceptance } from './file-scan.js';
import { getPrivateObjectStore } from './file-storage.js';
import { resolveDocMaxBytes } from './file-limits.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HHMM = /^\d{2}:\d{2}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function requireTime(value: string, field: string): string {
  if (!HHMM.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} must be HH:MM`);
  return value;
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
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
    [newId(), accountId, action, entityType, entityId, summary.slice(0, 240)],
  );
}

export async function isActiveFormTeacher(client: PoolClient, accountId: string): Promise<boolean> {
  const row = await client.query(
    `SELECT 1
     FROM form_teacher_assignments f
     JOIN staff_profiles s ON s.id = f.staff_profile_id
     WHERE s.account_id = $1 AND f.status = 'active'
     LIMIT 1`,
    [accountId],
  );
  return Boolean(row.rows[0]);
}

export async function transportCaps(client: PoolClient, accountId: string) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const driver = await accountHasRole(client, accountId, 'driver');
  const coordinator = await accountHasRole(client, accountId, 'bus_coordinator');
  const parent = await accountHasRole(client, accountId, 'parent');
  const student = await accountHasRole(client, accountId, 'student');
  const accounts = await accountHasRole(client, accountId, 'accounts');
  const formTeacher = await isActiveFormTeacher(client, accountId);
  return {
    admin,
    driver,
    coordinator,
    parent,
    student,
    accounts,
    formTeacher,
    canSetup: admin,
    canFee: admin || accounts,
    canIncident: admin || driver || coordinator || formTeacher,
    canScan: admin || driver || coordinator || formTeacher || parent || student,
    canToday: admin || driver || coordinator || formTeacher || parent || student,
    canSos: admin || driver || coordinator || formTeacher,
    canOwnBio: driver || coordinator,
  };
}

async function requireCap(
  client: PoolClient,
  accountId: string,
  key: keyof Awaited<ReturnType<typeof transportCaps>>,
): Promise<Awaited<ReturnType<typeof transportCaps>>> {
  const caps = await transportCaps(client, accountId);
  if (!caps[key]) throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  return caps;
}

export async function listSecurityOperatives(client: PoolClient, accountId: string) {
  const caps = await transportCaps(client, accountId);
  if (!caps.canSos && !caps.admin) throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  const rows = await client.query(
    `SELECT id, display_name, phone_e164, created_at FROM security_operatives ORDER BY display_name`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: String(r.display_name),
    phoneE164: String(r.phone_e164),
    createdAt: new Date(String(r.created_at)).toISOString(),
  }));
}

export async function addSecurityOperative(
  client: PoolClient,
  accountId: string,
  input: { name: string; phoneE164: string },
) {
  await requireCap(client, accountId, 'admin');
  const name = input.name.trim();
  const phone = input.phoneE164.trim();
  if (name.length < 2) throw new TenantAccessError('VALIDATION_ERROR', 'Name is required');
  if (phone.length < 8) throw new TenantAccessError('VALIDATION_ERROR', 'Phone is required');
  const id = newId();
  await client.query(
    `INSERT INTO security_operatives (id, display_name, phone_e164, created_by) VALUES ($1,$2,$3,$4)`,
    [id, name.slice(0, 120), phone.slice(0, 20), accountId],
  );
  await audit(client, accountId, 'transport.operative.create', 'security_operative', id, name);
  return { id, name, phoneE164: phone };
}

export async function deleteSecurityOperative(client: PoolClient, accountId: string, id: string) {
  await requireCap(client, accountId, 'admin');
  requireUuid(id, 'id');
  const result = await client.query(`DELETE FROM security_operatives WHERE id = $1 RETURNING id`, [id]);
  if (!result.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Operative not found');
}

export async function sosReadiness(client: PoolClient, accountId: string) {
  const caps = await transportCaps(client, accountId);
  if (!caps.canSos && !caps.admin) {
    throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  }
  const admins = await client.query(
    `SELECT a.id, a.phone_e164, a.email_normalized, a.display_name
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE r.role_id = 'school_admin' AND a.status = 'active'`,
  );
  const phones = admins.rows
    .map((r) => (r.phone_e164 == null ? '' : String(r.phone_e164).trim()))
    .filter((p) => p.length >= 8);
  const operatives = await client.query(`SELECT count(*)::int AS c FROM security_operatives`);
  return {
    adminPhoneConfigured: phones.length > 0,
    adminPhones: phones,
    operativeCount: Number(operatives.rows[0]?.c ?? 0),
    banner: phones.length > 0 ? null : 'School owner / admin phone number needs to be completed before SOS SMS can send.',
  };
}

export async function listFatalityOptions(client: PoolClient) {
  const rows = await client.query(
    `SELECT id, code, label, system FROM transport_fatality_options ORDER BY system DESC, label`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    code: String(r.code),
    label: String(r.label),
    system: Boolean(r.system),
  }));
}

export async function addFatalityOption(
  client: PoolClient,
  accountId: string,
  input: { code: string; label: string },
) {
  await requireCap(client, accountId, 'admin');
  const code = input.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  const label = input.label.trim().slice(0, 80);
  if (code.length < 2 || label.length < 2) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Code and label are required');
  }
  const id = newId();
  await client.query(
    `INSERT INTO transport_fatality_options (id, code, label, system, created_by)
     VALUES ($1,$2,$3,false,$4)`,
    [id, code, label, accountId],
  );
  return { id, code, label, system: false };
}

function presenceOf(r: Record<string, unknown>) {
  const lastClock = r.last_clock_kind == null ? null : String(r.last_clock_kind);
  const clockAt = r.last_clock_at == null ? null : new Date(String(r.last_clock_at)).toISOString();
  const scanAt = r.last_scan_at == null ? null : new Date(String(r.last_scan_at)).toISOString();
  const lastSeenAt =
    clockAt && scanAt ? (clockAt > scanAt ? clockAt : scanAt) : (clockAt ?? scanAt);
  const onRoad = lastClock === 'clock_in';
  return {
    status: onRoad ? ('on_road' as const) : ('off_road' as const),
    statusLabel: onRoad ? 'On road' : 'Off road (Parked)',
    lastSeenAt,
  };
}

const DRIVER_PRESENCE = `LEFT JOIN LATERAL (
    SELECT c.kind AS last_clock_kind, c.created_at AS last_clock_at
    FROM transport_driver_clocks c
    WHERE c.driver_id = d.id
    ORDER BY c.created_at DESC
    LIMIT 1
  ) clk ON true
  LEFT JOIN LATERAL (
    SELECT max(s.scanned_at) AS last_scan_at
    FROM transport_scans s
    WHERE s.actor_account_id = d.account_id
  ) sc ON true`;

function mapVehicle(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    plateNumber: String(r.plate_number),
    seatCount: Number(r.seat_count),
    description: String(r.description ?? ''),
    lastServicedOn: r.last_serviced_on == null ? null : isoDate(r.last_serviced_on),
    nextServiceOn: r.next_service_on == null ? null : isoDate(r.next_service_on),
    routeId: r.route_id == null ? null : String(r.route_id),
    routeName: r.route_name == null ? null : String(r.route_name),
    driverId: r.driver_id == null ? null : String(r.driver_id),
    driverName: r.driver_name == null ? null : String(r.driver_name),
    ...presenceOf(r),
  };
}

export async function listVehicles(client: PoolClient, accountId: string) {
  const caps = await transportCaps(client, accountId);
  if (!caps.admin && !caps.driver && !caps.coordinator && !caps.formTeacher) {
    throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  }
  const params: string[] = [];
  let where = '';
  if (caps.driver && !caps.admin) {
    params.push(accountId);
    where = `WHERE d.account_id = $1`;
  }
  const rows = await client.query(
    `SELECT DISTINCT ON (v.id)
            v.*, r.id AS route_id, r.name AS route_name, d.id AS driver_id, d.full_name AS driver_name,
            clk.last_clock_kind, clk.last_clock_at, sc.last_scan_at
     FROM transport_vehicles v
     LEFT JOIN transport_routes r ON r.vehicle_id = v.id
     LEFT JOIN transport_drivers d ON d.id = r.driver_id
     ${DRIVER_PRESENCE}
     ${where}
     ORDER BY v.id, r.name NULLS LAST`,
    params,
  );
  return rows.rows
    .map((r) => mapVehicle(r as Record<string, unknown>))
    .sort((a, b) => a.plateNumber.localeCompare(b.plateNumber));
}

export async function createVehicle(
  client: PoolClient,
  accountId: string,
  input: {
    plateNumber: string;
    seatCount: number;
    description?: string | undefined;
    lastServicedOn?: string | null | undefined;
    nextServiceOn?: string | null | undefined;
  },
) {
  await requireCap(client, accountId, 'canSetup');
  const plate = input.plateNumber.trim().toUpperCase();
  const seats = Math.floor(Number(input.seatCount));
  if (!plate) throw new TenantAccessError('VALIDATION_ERROR', 'Plate number is required');
  if (!Number.isFinite(seats) || seats < 1) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Seat count is required');
  }
  const id = newId();
  await client.query(
    `INSERT INTO transport_vehicles
       (id, plate_number, seat_count, description, last_serviced_on, next_service_on, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      id,
      plate.slice(0, 32),
      seats,
      (input.description ?? '').trim().slice(0, 500),
      input.lastServicedOn && ISO_DATE.test(input.lastServicedOn) ? input.lastServicedOn : null,
      input.nextServiceOn && ISO_DATE.test(input.nextServiceOn) ? input.nextServiceOn : null,
      accountId,
    ],
  );
  if (input.nextServiceOn && ISO_DATE.test(input.nextServiceOn)) {
    await upsertSourcedCalendarEvent(client, accountId, {
      title: `Vehicle service due — ${plate}`,
      body: `Next service for ${plate}`,
      eventDate: input.nextServiceOn,
      sourceType: 'transport_vehicle_service',
      sourceId: id,
    });
  }
  await audit(client, accountId, 'transport.vehicle.create', 'transport_vehicle', id, plate);
  const row = await client.query(`SELECT * FROM transport_vehicles WHERE id = $1`, [id]);
  return mapVehicle(row.rows[0] as Record<string, unknown>);
}

export async function uploadVehicleDoc(
  client: PoolClient,
  accountId: string,
  tenantId: string,
  vehicleId: string,
  file: { buffer: Buffer; originalName: string },
) {
  await requireCap(client, accountId, 'canSetup');
  requireUuid(vehicleId, 'vehicleId');
  const exists = await client.query(`SELECT id FROM transport_vehicles WHERE id = $1`, [vehicleId]);
  if (!exists.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Vehicle not found');
  const maxBytes = Math.min(resolveDocMaxBytes(), 5 * 1024 * 1024);
  if (file.buffer.length > maxBytes) {
    throw new TenantAccessError('FILE_TOO_LARGE', 'Vehicle document must be 5MB or smaller');
  }
  const validated = validateDocumentUpload({
    originalFilename: file.originalName,
    declaredMime: undefined,
    bytes: file.buffer,
    maxBytes,
  });
  const scanner = getFileScanner();
  const scan = await scanner.scan(file.buffer, validated.detectedMime);
  if (!scanAuthorizesAcceptance(scan) || scan.status !== 'clean') {
    throw new TenantAccessError('FILE_SCAN_REJECTED', 'Document did not pass malware scan');
  }
  const checksum = createHash('sha256').update(file.buffer).digest('hex');
  const { storageKey } = await getPrivateObjectStore().putObject({
    tenantId,
    bytes: file.buffer,
    contentType: validated.detectedMime,
  });
  const id = newId();
  await client.query(
    `INSERT INTO transport_vehicle_docs (
       id, vehicle_id, original_filename, detected_mime, byte_size, checksum_sha256,
       storage_key, scan_status, scan_engine, scan_detail, uploaded_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      id,
      vehicleId,
      validated.safeOriginalFilename,
      validated.detectedMime,
      validated.byteSize,
      checksum,
      storageKey,
      scan.status,
      scan.engine,
      scan.detail ?? null,
      accountId,
    ],
  );
  return { id, filename: validated.safeOriginalFilename, mime: validated.detectedMime };
}

function mapDriver(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    accountId: String(r.account_id),
    fullName: String(r.full_name),
    whatsappNumber: r.whatsapp_number == null ? null : String(r.whatsapp_number),
    contactDetails: String(r.contact_details ?? ''),
    licenseNumber: String(r.license_number ?? ''),
    licenseExpiry: r.license_expiry == null ? null : isoDate(r.license_expiry),
    healthConcern: String(r.health_concern ?? ''),
    plateNumber: r.plate_number == null ? null : String(r.plate_number),
    routeId: r.route_id == null ? null : String(r.route_id),
    routeName: r.route_name == null ? null : String(r.route_name),
    ...presenceOf(r),
  };
}

const DRIVER_LIST_SQL = `SELECT DISTINCT ON (d.id)
            d.*, r.id AS route_id, r.name AS route_name, v.plate_number,
            clk.last_clock_kind, clk.last_clock_at, sc.last_scan_at
     FROM transport_drivers d
     LEFT JOIN transport_routes r ON r.driver_id = d.id
     LEFT JOIN transport_vehicles v ON v.id = r.vehicle_id
     ${DRIVER_PRESENCE}`;

export async function listDrivers(client: PoolClient, accountId: string) {
  const caps = await transportCaps(client, accountId);
  if (!caps.admin && !caps.driver && !caps.coordinator) {
    throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  }
  const params: string[] = [];
  let where = '';
  if (caps.driver && !caps.admin) {
    params.push(accountId);
    where = `WHERE d.account_id = $1`;
  }
  const rows = await client.query(
    `${DRIVER_LIST_SQL} ${where} ORDER BY d.id, r.name NULLS LAST`,
    params,
  );
  return rows.rows
    .map((r) => mapDriver(r as Record<string, unknown>))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export async function assignDriverToRoute(
  client: PoolClient,
  accountId: string,
  driverId: string,
  routeId: string,
) {
  await requireCap(client, accountId, 'canSetup');
  const driver = await getDriver(client, accountId, driverId);
  if (driver.routeId) {
    throw new TenantAccessError('DRIVER_HAS_ROUTE', 'This driver already has a route');
  }
  requireUuid(routeId, 'routeId');
  const route = await client.query(`SELECT id, driver_id, name FROM transport_routes WHERE id = $1`, [
    routeId,
  ]);
  if (!route.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Route not found');
  if (route.rows[0].driver_id != null) {
    throw new TenantAccessError('ROUTE_HAS_DRIVER', 'That route already has a driver');
  }
  return patchRoute(client, accountId, routeId, { driverId });
}

export async function assignDriverVehicle(
  client: PoolClient,
  accountId: string,
  driverId: string,
  vehicleId: string | null,
) {
  await requireCap(client, accountId, 'canSetup');
  const driver = await getDriver(client, accountId, driverId);
  if (!driver.routeId) {
    throw new TenantAccessError('DRIVER_NEEDS_ROUTE', 'Assign a route before adding a vehicle');
  }
  return patchRoute(client, accountId, driver.routeId, { vehicleId });
}

export async function getDriver(client: PoolClient, accountId: string, driverId: string) {
  const caps = await transportCaps(client, accountId);
  if (!caps.admin && !caps.driver && !caps.coordinator && !caps.formTeacher) {
    throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  }
  requireUuid(driverId, 'driverId');
  const params: string[] = [driverId];
  let where = `WHERE d.id = $1`;
  if (caps.driver && !caps.admin && !caps.coordinator && !caps.formTeacher) {
    params.push(accountId);
    where += ` AND d.account_id = $2`;
  }
  const rows = await client.query(
    `${DRIVER_LIST_SQL} ${where} ORDER BY d.id, r.name NULLS LAST`,
    params,
  );
  if (!rows.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Driver not found');
  return mapDriver(rows.rows[0] as Record<string, unknown>);
}

async function ensureOwnDriverBio(client: PoolClient, accountId: string): Promise<string> {
  const existing = await client.query(`SELECT id FROM transport_drivers WHERE account_id = $1`, [
    accountId,
  ]);
  if (existing.rows[0]) return String(existing.rows[0].id);
  const staff = await staffProfileForAccount(client, accountId);
  const account = await client.query(
    `SELECT display_name FROM school_accounts WHERE id = $1`,
    [accountId],
  );
  const fullName = (
    staff
      ? `${staff.givenName} ${staff.familyName}`
      : String(account.rows[0]?.display_name ?? 'Driver')
  )
    .trim()
    .slice(0, 160);
  const id = newId();
  await client.query(
    `INSERT INTO transport_drivers (
       id, account_id, full_name, whatsapp_number, contact_details, license_number,
       license_expiry, health_concern, created_by
     ) VALUES ($1,$2,$3,NULL,'','',NULL,'',$4)`,
    [id, accountId, fullName || 'Driver', accountId],
  );
  await audit(client, accountId, 'transport.driver.ensure', 'transport_driver', id, fullName);
  return id;
}

export async function clockDriver(
  client: PoolClient,
  accountId: string,
  kind: 'clock_in' | 'clock_out',
) {
  await requireCap(client, accountId, 'canOwnBio');
  const driverId = await ensureOwnDriverBio(client, accountId);
  const id = newId();
  await client.query(
    `INSERT INTO transport_driver_clocks (id, driver_id, kind, source) VALUES ($1,$2,$3,'dashboard')`,
    [id, driverId, kind],
  );
  await audit(client, accountId, 'transport.driver.clock', 'transport_driver', driverId, kind);
  return getDriver(client, accountId, driverId);
}

export async function listDriverAccounts(client: PoolClient, accountId: string) {
  await requireCap(client, accountId, 'canSetup');
  const rows = await client.query(
    `SELECT a.id, a.display_name, a.email_normalized
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE r.role_id = 'driver' AND a.status = 'active'
     ORDER BY a.display_name`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    displayName: String(r.display_name),
    email: String(r.email_normalized),
  }));
}

export async function listTransportPupils(
  client: PoolClient,
  accountId: string,
  academicYearId: string,
) {
  await requireCap(client, accountId, 'canSetup');
  requireUuid(academicYearId, 'academicYearId');
  const rows = await client.query(
    `SELECT sp.id, sp.given_name, sp.family_name, sp.admission_number
     FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     WHERE e.academic_year_id = $1 AND e.status = 'enrolled' AND sp.status = 'active'
     ORDER BY sp.family_name, sp.given_name`,
    [academicYearId],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: `${r.given_name} ${r.family_name}`.trim(),
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
  }));
}

function splitPersonName(fullName: string): { givenName: string; familyName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const givenName = (parts[0] ?? fullName).slice(0, 80);
  const familyName = (parts.slice(1).join(' ') || 'Driver').slice(0, 80);
  return { givenName, familyName };
}

export function normalizeWhatsApp(raw: string): string {
  const compact = raw.trim().replace(/[\s()-]/g, '');
  if (!/^\+?[0-9]+$/.test(compact)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'WhatsApp number must be digits, with optional +');
  }
  let digits = compact.replace(/^\+/, '');
  if (digits.startsWith('0') && digits.length === 11) digits = `234${digits.slice(1)}`;
  if (digits.length < 8 || digits.length > 15) {
    throw new TenantAccessError('VALIDATION_ERROR', 'WhatsApp number is not a valid phone number');
  }
  return `+${digits}`;
}

export async function createDriver(
  client: PoolClient,
  accountId: string,
  input: {
    staffAccountId?: string | undefined;
    email?: string | undefined;
    fullName: string;
    whatsappNumber?: string | null | undefined;
    contactDetails?: string | undefined;
    licenseNumber?: string | undefined;
    licenseExpiry?: string | null | undefined;
    healthConcern?: string | undefined;
  },
) {
  await requireCap(client, accountId, 'canSetup');
  const name = input.fullName.trim();
  if (name.length < 2) throw new TenantAccessError('VALIDATION_ERROR', 'Full name is required');
  if (!/^[\p{L}][\p{L} .'-]*$/u.test(name)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Full name may only include letters, spaces, hyphen or apostrophe');
  }
  const whatsapp =
    input.whatsappNumber && input.whatsappNumber.trim()
      ? normalizeWhatsApp(input.whatsappNumber)
      : null;
  let staffAccountId = input.staffAccountId ? requireUuid(input.staffAccountId, 'staffAccountId') : '';
  let passwordSetup: {
    email: string;
    whatsappNumber: string;
    acceptPath: string;
    token: string;
  } | null = null;

  if (!staffAccountId) {
    const email = (input.email ?? '').trim();
    if (!email) throw new TenantAccessError('VALIDATION_ERROR', 'Email is required');
    if (!whatsapp) {
      throw new TenantAccessError(
        'VALIDATION_ERROR',
        'WhatsApp number is required so the password link can be sent',
      );
    }
    const { givenName, familyName } = splitPersonName(name);
    const invitation = await inviteStaffMember(client, accountId, {
      email,
      role: 'driver',
      givenName,
      familyName,
    });
    staffAccountId = invitation.accountId;
    const existingProfile = await staffProfileForAccount(client, invitation.accountId);
    if (!existingProfile) {
      await createStaffProfile(client, accountId, {
        givenName,
        familyName,
        accountId: invitation.accountId,
        jobTitle: 'Driver',
        department: 'Non-academic staff',
      });
    }
    passwordSetup = {
      email: invitation.email,
      whatsappNumber: whatsapp,
      acceptPath: invitation.acceptPath,
      token: invitation.token,
    };
  } else {
    const hasDriverRole = await accountHasRole(client, staffAccountId, 'driver');
    if (!hasDriverRole) {
      throw new TenantAccessError('DRIVER_ROLE_REQUIRED', 'Account must have the driver role');
    }
  }

  const id = newId();
  await client.query(
    `INSERT INTO transport_drivers (
       id, account_id, full_name, whatsapp_number, contact_details, license_number,
       license_expiry, health_concern, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      id,
      staffAccountId,
      name.slice(0, 160),
      whatsapp,
      (input.contactDetails ?? '').trim().slice(0, 500),
      (input.licenseNumber ?? '').trim().slice(0, 80),
      input.licenseExpiry && ISO_DATE.test(input.licenseExpiry) ? input.licenseExpiry : null,
      (input.healthConcern ?? '').trim().slice(0, 500),
      accountId,
    ],
  );
  await audit(client, accountId, 'transport.driver.create', 'transport_driver', id, name);
  const row = await client.query(`SELECT * FROM transport_drivers WHERE id = $1`, [id]);
  return {
    driver: mapDriver(row.rows[0] as Record<string, unknown>),
    passwordSetup,
  };
}

export async function patchOwnDriverBio(
  client: PoolClient,
  accountId: string,
  input: {
    fullName?: string | undefined;
    whatsappNumber?: string | null | undefined;
    contactDetails?: string | undefined;
    healthConcern?: string | undefined;
  },
) {
  await requireCap(client, accountId, 'canOwnBio');
  const existing = await client.query(`SELECT * FROM transport_drivers WHERE account_id = $1`, [
    accountId,
  ]);
  if (!existing.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Driver bio not found');
  const r = existing.rows[0] as Record<string, unknown>;
  await client.query(
    `UPDATE transport_drivers
     SET full_name = $2, whatsapp_number = $3, contact_details = $4, health_concern = $5, updated_at = now()
     WHERE id = $1`,
    [
      r.id,
      (input.fullName ?? String(r.full_name)).trim().slice(0, 160),
      input.whatsappNumber === undefined
        ? r.whatsapp_number
        : input.whatsappNumber?.trim() || null,
      (input.contactDetails ?? String(r.contact_details ?? '')).trim().slice(0, 500),
      (input.healthConcern ?? String(r.health_concern ?? '')).trim().slice(0, 500),
    ],
  );
  const row = await client.query(`SELECT * FROM transport_drivers WHERE id = $1`, [r.id]);
  return mapDriver(row.rows[0] as Record<string, unknown>);
}

function mapRoute(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    vehicleId: r.vehicle_id == null ? null : String(r.vehicle_id),
    driverId: r.driver_id == null ? null : String(r.driver_id),
    pickupTime: String(r.pickup_time),
    dropoffTime: String(r.dropoff_time),
    amountKobo: Number(r.amount_kobo ?? 0),
    plateNumber: r.plate_number == null ? null : String(r.plate_number),
    driverName: r.driver_name == null ? null : String(r.driver_name),
    studentCount: r.student_count == null ? 0 : Number(r.student_count),
    stopCount: r.stop_count == null ? 0 : Number(r.stop_count),
    seatCount: r.seat_count == null ? null : Number(r.seat_count),
  };
}

const ROUTE_SELECT = `SELECT r.*, v.plate_number, d.full_name AS driver_name,
            (SELECT count(*)::int FROM transport_stops s WHERE s.route_id = r.id) AS stop_count
     FROM transport_routes r
     LEFT JOIN transport_vehicles v ON v.id = r.vehicle_id
     LEFT JOIN transport_drivers d ON d.id = r.driver_id`;

export async function listRoutes(
  client: PoolClient,
  accountId: string,
  academicTermId?: string | undefined,
) {
  const caps = await transportCaps(client, accountId);
  if (!caps.canToday && !caps.admin) throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  const params: unknown[] = [];
  let studentSql = `(SELECT count(*)::int FROM transport_route_students rs WHERE rs.route_id = r.id)`;
  if (academicTermId) {
    requireUuid(academicTermId, 'academicTermId');
    params.push(academicTermId);
    studentSql = `(SELECT count(*)::int FROM transport_route_students rs WHERE rs.route_id = r.id AND rs.academic_term_id = $1)`;
  }
  const rows = await client.query(
    `SELECT r.*, v.plate_number, d.full_name AS driver_name,
            (SELECT count(*)::int FROM transport_stops s WHERE s.route_id = r.id) AS stop_count,
            ${studentSql} AS student_count,
            v.seat_count
     FROM transport_routes r
     LEFT JOIN transport_vehicles v ON v.id = r.vehicle_id
     LEFT JOIN transport_drivers d ON d.id = r.driver_id
     ORDER BY r.name`,
    params,
  );
  return rows.rows.map((r) => mapRoute(r as Record<string, unknown>));
}

export async function listRouteOccupancy(
  client: PoolClient,
  accountId: string,
  academicTermId: string,
) {
  requireUuid(academicTermId, 'academicTermId');
  const routes = await listRoutes(client, accountId, academicTermId);
  return routes.map((r) => ({
    ...r,
    freeSeats: r.seatCount == null ? null : Math.max(0, r.seatCount - r.studentCount),
  }));
}

async function assertVehicleDriver(
  client: PoolClient,
  vehicleId: string | null,
  driverId: string | null,
  routeId?: string | undefined,
) {
  if (vehicleId) {
    const v = await client.query(`SELECT id FROM transport_vehicles WHERE id = $1`, [vehicleId]);
    if (!v.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Vehicle not found');
    const taken = await client.query(
      `SELECT id FROM transport_routes WHERE vehicle_id = $1 AND ($2::uuid IS NULL OR id <> $2)`,
      [vehicleId, routeId ?? null],
    );
    if (taken.rows[0]) {
      throw new TenantAccessError('VEHICLE_IN_USE', 'That vehicle is already assigned to another route');
    }
  }
  if (driverId) {
    const d = await client.query(`SELECT id FROM transport_drivers WHERE id = $1`, [driverId]);
    if (!d.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Driver not found');
    const taken = await client.query(
      `SELECT id FROM transport_routes WHERE driver_id = $1 AND ($2::uuid IS NULL OR id <> $2)`,
      [driverId, routeId ?? null],
    );
    if (taken.rows[0]) {
      throw new TenantAccessError('DRIVER_HAS_ROUTE', 'That driver is already assigned to another route or vehicle');
    }
  }
}

export async function createRoute(
  client: PoolClient,
  accountId: string,
  input: {
    name: string;
    vehicleId?: string | null | undefined;
    driverId?: string | null | undefined;
    pickupTime?: string | undefined;
    dropoffTime?: string | undefined;
    amountKobo?: number | undefined;
    stops?: Array<{ name: string; pickupTime?: string | null | undefined; dropoffTime?: string | null | undefined }> | undefined;
  },
) {
  await requireCap(client, accountId, 'canSetup');
  const name = input.name.trim();
  if (!name) throw new TenantAccessError('VALIDATION_ERROR', 'Route name is required');
  const vehicleId = input.vehicleId ? requireUuid(input.vehicleId, 'vehicleId') : null;
  const driverId = input.driverId ? requireUuid(input.driverId, 'driverId') : null;
  await assertVehicleDriver(client, vehicleId, driverId);
  const amount = Math.floor(Number(input.amountKobo ?? 0));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new TenantAccessError('VALIDATION_ERROR', 'amountKobo is invalid');
  }
  const id = newId();
  await client.query(
    `INSERT INTO transport_routes
       (id, name, vehicle_id, driver_id, pickup_time, dropoff_time, amount_kobo, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      name.slice(0, 160),
      vehicleId,
      driverId,
      requireTime(input.pickupTime ?? '07:00', 'pickupTime'),
      requireTime(input.dropoffTime ?? '15:00', 'dropoffTime'),
      amount,
      accountId,
    ],
  );
  const stops = input.stops ?? [];
  for (let i = 0; i < stops.length; i += 1) {
    const s = stops[i]!;
    await client.query(
      `INSERT INTO transport_stops (id, route_id, sequence_no, name, pickup_time, dropoff_time)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        newId(),
        id,
        i + 1,
        s.name.trim().slice(0, 160),
        s.pickupTime && HHMM.test(s.pickupTime) ? s.pickupTime : null,
        s.dropoffTime && HHMM.test(s.dropoffTime) ? s.dropoffTime : null,
      ],
    );
  }
  await audit(client, accountId, 'transport.route.create', 'transport_route', id, name);
  return getRoute(client, accountId, id);
}

export async function patchRoute(
  client: PoolClient,
  accountId: string,
  routeId: string,
  input: {
    name?: string | undefined;
    vehicleId?: string | null | undefined;
    driverId?: string | null | undefined;
    pickupTime?: string | undefined;
    dropoffTime?: string | undefined;
    amountKobo?: number | undefined;
  },
) {
  await requireCap(client, accountId, 'canSetup');
  requireUuid(routeId, 'routeId');
  const existing = await client.query(`SELECT * FROM transport_routes WHERE id = $1`, [routeId]);
  if (!existing.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Route not found');
  const cur = existing.rows[0] as Record<string, unknown>;
  const name = (input.name ?? String(cur.name)).trim();
  if (!name) throw new TenantAccessError('VALIDATION_ERROR', 'Route name is required');
  const vehicleId =
    input.vehicleId === undefined
      ? (cur.vehicle_id == null ? null : String(cur.vehicle_id))
      : input.vehicleId
        ? requireUuid(input.vehicleId, 'vehicleId')
        : null;
  const driverId =
    input.driverId === undefined
      ? (cur.driver_id == null ? null : String(cur.driver_id))
      : input.driverId
        ? requireUuid(input.driverId, 'driverId')
        : null;
  await assertVehicleDriver(client, vehicleId, driverId, routeId);
  const amount =
    input.amountKobo === undefined ? Number(cur.amount_kobo ?? 0) : Math.floor(Number(input.amountKobo));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new TenantAccessError('VALIDATION_ERROR', 'amountKobo is invalid');
  }
  await client.query(
    `UPDATE transport_routes
     SET name = $2, vehicle_id = $3, driver_id = $4, pickup_time = $5, dropoff_time = $6,
         amount_kobo = $7, updated_at = now()
     WHERE id = $1`,
    [
      routeId,
      name.slice(0, 160),
      vehicleId,
      driverId,
      input.pickupTime ? requireTime(input.pickupTime, 'pickupTime') : String(cur.pickup_time),
      input.dropoffTime ? requireTime(input.dropoffTime, 'dropoffTime') : String(cur.dropoff_time),
      amount,
    ],
  );
  if (amount > 0) {
    await upsertTransportFeeSettings(client, accountId, { amountKobo: amount });
  }
  await audit(client, accountId, 'transport.route.patch', 'transport_route', routeId, name);
  return getRoute(client, accountId, routeId);
}

export async function getRoute(client: PoolClient, accountId: string, routeId: string) {
  await transportCaps(client, accountId);
  requireUuid(routeId, 'routeId');
  const row = await client.query(`${ROUTE_SELECT} WHERE r.id = $1`, [routeId]);
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Route not found');
  const stops = await client.query(
    `SELECT id, sequence_no, name, pickup_time, dropoff_time
     FROM transport_stops WHERE route_id = $1 ORDER BY sequence_no`,
    [routeId],
  );
  return {
    ...mapRoute(row.rows[0] as Record<string, unknown>),
    stops: stops.rows.map((s) => ({
      id: String(s.id),
      sequenceNo: Number(s.sequence_no),
      name: String(s.name),
      pickupTime: s.pickup_time == null ? null : String(s.pickup_time),
      dropoffTime: s.dropoff_time == null ? null : String(s.dropoff_time),
    })),
  };
}

export async function replaceRouteStops(
  client: PoolClient,
  accountId: string,
  routeId: string,
  stops: Array<{ name: string; pickupTime?: string | null | undefined; dropoffTime?: string | null | undefined }>,
) {
  await requireCap(client, accountId, 'canSetup');
  requireUuid(routeId, 'routeId');
  await client.query(`DELETE FROM transport_stops WHERE route_id = $1`, [routeId]);
  for (let i = 0; i < stops.length; i += 1) {
    const s = stops[i]!;
    await client.query(
      `INSERT INTO transport_stops (id, route_id, sequence_no, name, pickup_time, dropoff_time)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        newId(),
        routeId,
        i + 1,
        s.name.trim().slice(0, 160),
        s.pickupTime && HHMM.test(s.pickupTime) ? s.pickupTime : null,
        s.dropoffTime && HHMM.test(s.dropoffTime) ? s.dropoffTime : null,
      ],
    );
  }
  return getRoute(client, accountId, routeId);
}

export async function deleteRoute(client: PoolClient, accountId: string, routeId: string) {
  await requireCap(client, accountId, 'canSetup');
  requireUuid(routeId, 'routeId');
  const assigned = await client.query(
    `SELECT count(*)::int AS c FROM transport_route_students WHERE route_id = $1`,
    [routeId],
  );
  if (Number(assigned.rows[0]?.c ?? 0) > 0) {
    throw new TenantAccessError(
      'ROUTE_HAS_STUDENTS',
      'Delete is blocked while students are assigned to this route',
    );
  }
  await client.query(`DELETE FROM transport_routes WHERE id = $1`, [routeId]);
  await audit(client, accountId, 'transport.route.delete', 'transport_route', routeId, 'deleted');
  return { deleted: true };
}

export async function getTransportFeeSettings(client: PoolClient, accountId: string) {
  const caps = await transportCaps(client, accountId);
  if (!caps.canFee) throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  const row = await client.query(
    `SELECT s.amount_kobo, s.fee_category_id, s.fee_catalog_item_id, i.name AS item_name
     FROM transport_fee_settings s
     LEFT JOIN fee_catalog_items i ON i.id = s.fee_catalog_item_id
     WHERE s.id = 1`,
  );
  const r = row.rows[0] as Record<string, unknown> | undefined;
  return {
    amountKobo: Number(r?.amount_kobo ?? 0),
    feeCategoryId: r?.fee_category_id == null ? null : String(r.fee_category_id),
    feeCatalogItemId: r?.fee_catalog_item_id == null ? null : String(r.fee_catalog_item_id),
    catalogItemName: r?.item_name == null ? null : String(r.item_name),
  };
}

export async function upsertTransportFeeSettings(
  client: PoolClient,
  accountId: string,
  input: { amountKobo: number },
) {
  await requireCap(client, accountId, 'canFee');
  const amount = Math.floor(Number(input.amountKobo));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new TenantAccessError('VALIDATION_ERROR', 'amountKobo is invalid');
  }
  let categoryId: string;
  const cat = await client.query(
    `SELECT id FROM fee_categories WHERE lower(name) = 'transport' LIMIT 1`,
  );
  if (cat.rows[0]) categoryId = String(cat.rows[0].id);
  else {
    categoryId = newId();
    await client.query(
      `INSERT INTO fee_categories (id, name, description, created_by)
       VALUES ($1,'Transport','Home–school student transport',$2)`,
      [categoryId, accountId],
    );
  }
  const existing = await client.query(`SELECT fee_catalog_item_id FROM transport_fee_settings WHERE id = 1`);
  let itemId = existing.rows[0]?.fee_catalog_item_id
    ? String(existing.rows[0].fee_catalog_item_id)
    : '';
  if (itemId) {
    await client.query(
      `UPDATE fee_catalog_items SET amount_kobo = $2, updated_at = now(), active = true WHERE id = $1`,
      [itemId, amount],
    );
  } else {
    itemId = newId();
    await client.query(
      `INSERT INTO fee_catalog_items (
         id, category_id, name, amount_kobo, currency, created_by
       ) VALUES ($1,$2,'Student transport (termly)',$3,'NGN',$4)`,
      [itemId, categoryId, amount, accountId],
    );
  }
  await client.query(
    `INSERT INTO transport_fee_settings (id, fee_category_id, fee_catalog_item_id, amount_kobo, updated_by, updated_at)
     VALUES (1,$1,$2,$3,$4, now())
     ON CONFLICT (id) DO UPDATE SET
       fee_category_id = EXCLUDED.fee_category_id,
       fee_catalog_item_id = EXCLUDED.fee_catalog_item_id,
       amount_kobo = EXCLUDED.amount_kobo,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [categoryId, itemId, amount, accountId],
  );
  await audit(client, accountId, 'transport.fee.setup', 'transport_fee_settings', itemId, String(amount));
  return getTransportFeeSettings(client, accountId);
}

async function createTermlyTransportCharge(
  client: PoolClient,
  accountId: string,
  input: {
    studentId: string;
    academicYearId: string;
    academicTermId: string;
    routeName: string;
    amountKobo: number;
  },
): Promise<string | null> {
  const amount = Math.floor(Number(input.amountKobo));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new TenantAccessError(
      'TRANSPORT_FEE_NOT_SET',
      'Set the termly transport fee on this route before assigning students',
    );
  }
  const enrolled = await client.query(
    `SELECT e.class_group_id
     FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     WHERE e.student_id = $1 AND e.academic_year_id = $2 AND e.status = 'enrolled' AND sp.status = 'active'`,
    [input.studentId, input.academicYearId],
  );
  if (!enrolled.rows[0]) {
    throw new TenantAccessError('CHARGE_INELIGIBLE', 'Student is not enrolled in that year');
  }
  const chargeId = newId();
  await client.query(
    `INSERT INTO student_charges (
       id, student_id, academic_year_id, academic_term_id, class_group_id,
       name, amount_kobo, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      chargeId,
      input.studentId,
      input.academicYearId,
      input.academicTermId,
      enrolled.rows[0].class_group_id,
      `Transport — ${input.routeName}`.slice(0, 160),
      amount,
      accountId,
    ],
  );
  await audit(client, accountId, 'ledger.charge.create', 'student_charge', chargeId, 'transport termly');
  return chargeId;
}

export async function listRouteStudents(
  client: PoolClient,
  accountId: string,
  input: { routeId: string; academicYearId?: string | undefined; academicTermId?: string | undefined },
) {
  const caps = await transportCaps(client, accountId);
  if (!caps.admin && !caps.formTeacher && !caps.driver && !caps.coordinator) {
    throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  }
  requireUuid(input.routeId, 'routeId');
  const params: unknown[] = [input.routeId];
  const filters: string[] = ['rs.route_id = $1'];
  if (input.academicYearId) {
    requireUuid(input.academicYearId, 'academicYearId');
    params.push(input.academicYearId);
    filters.push(`rs.academic_year_id = $${params.length}`);
  }
  if (input.academicTermId) {
    requireUuid(input.academicTermId, 'academicTermId');
    params.push(input.academicTermId);
    filters.push(`rs.academic_term_id = $${params.length}`);
  }
  if (caps.formTeacher && !caps.admin) {
    params.push(accountId);
    filters.push(`e.class_group_id IN (
      SELECT f.class_group_id FROM form_teacher_assignments f
      JOIN staff_profiles s ON s.id = f.staff_profile_id
      WHERE s.account_id = $${params.length} AND f.status = 'active')`);
  }
  const rows = await client.query(
    `SELECT rs.*, sp.given_name, sp.family_name, sp.admission_number,
            y.name AS year_name, t.name AS term_name
     FROM transport_route_students rs
     JOIN student_profiles sp ON sp.id = rs.student_id
     JOIN academic_years y ON y.id = rs.academic_year_id
     JOIN academic_terms t ON t.id = rs.academic_term_id
     LEFT JOIN student_enrolments e
       ON e.student_id = rs.student_id AND e.academic_year_id = rs.academic_year_id
      AND e.status = 'enrolled'
     WHERE ${filters.join(' AND ')}
     ORDER BY sp.family_name, sp.given_name`,
    params,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    studentId: String(r.student_id),
    name: `${r.given_name} ${r.family_name}`.trim(),
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
    academicYearId: String(r.academic_year_id),
    academicTermId: String(r.academic_term_id),
    yearName: String(r.year_name),
    termName: String(r.term_name),
    pickupTime: r.pickup_time == null ? null : String(r.pickup_time),
    dropoffTime: r.dropoff_time == null ? null : String(r.dropoff_time),
  }));
}

export async function assignStudentToRoute(
  client: PoolClient,
  accountId: string,
  input: {
    routeId: string;
    studentId: string;
    academicYearId: string;
    academicTermId: string;
    pickupTime?: string | null | undefined;
    dropoffTime?: string | null | undefined;
  },
) {
  await requireCap(client, accountId, 'canSetup');
  const routeId = requireUuid(input.routeId, 'routeId');
  const studentId = requireUuid(input.studentId, 'studentId');
  const academicYearId = requireUuid(input.academicYearId, 'academicYearId');
  const academicTermId = requireUuid(input.academicTermId, 'academicTermId');
  const route = await client.query(
    `SELECT r.name, r.pickup_time, r.dropoff_time, r.amount_kobo, r.vehicle_id, v.seat_count
       FROM transport_routes r
       LEFT JOIN transport_vehicles v ON v.id = r.vehicle_id
      WHERE r.id = $1`,
    [routeId],
  );
  if (!route.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Route not found');
  const term = await client.query(`SELECT academic_year_id FROM academic_terms WHERE id = $1`, [
    academicTermId,
  ]);
  if (!term.rows[0] || String(term.rows[0].academic_year_id) !== academicYearId) {
    throw new TenantAccessError('FEE_SCOPE_INVALID', 'Term is not in that academic year');
  }
  const dup = await client.query(
    `SELECT id FROM transport_route_students WHERE student_id = $1 AND academic_term_id = $2`,
    [studentId, academicTermId],
  );
  if (dup.rows[0]) {
    throw new TenantAccessError('STUDENT_ON_ROUTE', 'Student is already on a route this term');
  }
  const seats = route.rows[0].seat_count == null ? null : Number(route.rows[0].seat_count);
  if (seats != null) {
    const occ = await client.query(
      `SELECT count(*)::int AS c FROM transport_route_students
        WHERE route_id = $1 AND academic_term_id = $2`,
      [routeId, academicTermId],
    );
    if (Number(occ.rows[0]?.c ?? 0) >= seats) {
      throw new TenantAccessError('ROUTE_FULL', 'This vehicle has no free seats for that term');
    }
  }
  const pickup =
    input.pickupTime && HHMM.test(input.pickupTime)
      ? input.pickupTime
      : String(route.rows[0].pickup_time);
  const dropoff =
    input.dropoffTime && HHMM.test(input.dropoffTime)
      ? input.dropoffTime
      : String(route.rows[0].dropoff_time);
  const chargeId = await createTermlyTransportCharge(client, accountId, {
    studentId,
    academicYearId,
    academicTermId,
    routeName: String(route.rows[0].name),
    amountKobo: Number(route.rows[0].amount_kobo ?? 0),
  });
  const id = newId();
  await client.query(
    `INSERT INTO transport_route_students (
       id, route_id, student_id, academic_year_id, academic_term_id,
       pickup_time, dropoff_time, assigned_by, ledger_charge_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, routeId, studentId, academicYearId, academicTermId, pickup, dropoff, accountId, chargeId],
  );
  return { id, ledgerChargeId: chargeId, pickupTime: pickup, dropoffTime: dropoff };
}

export async function todayList(
  client: PoolClient,
  accountId: string,
  date: string,
) {
  const caps = await transportCaps(client, accountId);
  if (!caps.canToday) throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  if (!ISO_DATE.test(date)) throw new TenantAccessError('VALIDATION_ERROR', 'date must be YYYY-MM-DD');
  const rows = await client.query(
    `SELECT r.id, r.name, r.pickup_time, r.dropoff_time, d.full_name AS driver_name,
            (SELECT count(*)::int FROM transport_route_students rs WHERE rs.route_id = r.id) AS student_count
     FROM transport_routes r
     LEFT JOIN transport_drivers d ON d.id = r.driver_id
     ORDER BY r.name`,
  );
  return {
    date,
    routes: rows.rows.map((r) => ({
      routeId: String(r.id),
      name: String(r.name),
      driverName: r.driver_name == null ? null : String(r.driver_name),
      pickupTime: String(r.pickup_time),
      dropoffTime: String(r.dropoff_time),
      studentCount: Number(r.student_count ?? 0),
    })),
  };
}

function escapeCsvCell(value: string): string {
  if (/[=+\-@]/.test(value.slice(0, 1))) return `"'${value.replace(/"/g, '""')}"`;
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function csvFromRows(headers: string[], rows: string[][]): string {
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) lines.push(row.map((c) => escapeCsvCell(c)).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

function excelFromRows(sheet: string, headers: string[], rows: string[][]): string {
  const cell = (v: string) =>
    `<Cell><Data ss:Type="String">${v
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')}</Data></Cell>`;
  const body = [
    `<Row>${headers.map((h) => cell(h)).join('')}</Row>`,
    ...rows.map((r) => `<Row>${r.map((c) => cell(c)).join('')}</Row>`),
  ].join('');
  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="${sheet.replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 31) || 'Today'}">
<Table>${body}</Table>
</Worksheet>
</Workbook>`;
}

function pdfFromLines(title: string, lines: string[]): Buffer {
  const safe = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const content = [`BT /F1 12 Tf 50 780 Td (${safe(title)}) Tj 0 -18 Td /F1 9 Tf`];
  for (const line of lines.slice(0, 40)) content.push(`0 -12 Td (${safe(line.slice(0, 110))}) Tj`);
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

export async function exportTodayList(
  client: PoolClient,
  accountId: string,
  date: string,
  format: 'csv' | 'excel' | 'pdf',
) {
  const data = await todayList(client, accountId, date);
  const headers = ['Route', 'Assigned driver', 'Pickup', 'Drop-off', 'Students'];
  const rows = data.routes.map((r) => [
    r.name,
    r.driverName ?? '',
    r.pickupTime,
    r.dropoffTime,
    String(r.studentCount),
  ]);
  if (format === 'csv') {
    return {
      filename: `transport-today-${date}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: Buffer.from(csvFromRows(headers, rows), 'utf8'),
    };
  }
  if (format === 'excel') {
    return {
      filename: `transport-today-${date}.xls`,
      contentType: 'application/vnd.ms-excel',
      body: Buffer.from(excelFromRows('Today', headers, rows), 'utf8'),
    };
  }
  const lines = [
    `Date ${date}`,
    ...data.routes.map(
      (r) => `${r.name} | ${r.driverName ?? '—'} | ${r.pickupTime}-${r.dropoffTime} | ${r.studentCount}`,
    ),
  ];
  return {
    filename: `transport-today-${date}.pdf`,
    contentType: 'application/pdf',
    body: pdfFromLines(`Transport today ${date}`, lines),
  };
}

export async function recordTransportScan(
  client: PoolClient,
  accountId: string,
  input: {
    qrToken: string;
    scanDate: string;
    clientEventId: string;
    latitude?: string | null | undefined;
    longitude?: string | null | undefined;
  },
) {
  const caps = await requireCap(client, accountId, 'canScan');
  if (!ISO_DATE.test(input.scanDate)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'scanDate must be YYYY-MM-DD');
  }
  const clientEventId = input.clientEventId.trim().slice(0, 80) || randomUUID();
  const existing = await client.query(`SELECT id FROM transport_scans WHERE client_event_id = $1`, [
    clientEventId,
  ]);
  if (existing.rows[0]) {
    return { id: String(existing.rows[0].id), duplicate: true };
  }
  const card = await client.query(
    `SELECT c.student_id
     FROM student_id_cards c
     JOIN student_profiles s ON s.id = c.student_id
     WHERE c.qr_token = $1 AND c.status = 'issued' AND s.status = 'active'`,
    [input.qrToken.trim()],
  );
  if (!card.rows[0]) throw new TenantAccessError('CARD_NOT_FOUND', 'Student ID / QR not found');
  const studentId = String(card.rows[0].student_id);
  const assignment = await client.query(
    `SELECT rs.route_id, r.pickup_time
     FROM transport_route_students rs
     JOIN transport_routes r ON r.id = rs.route_id
     JOIN academic_terms t ON t.id = rs.academic_term_id
     WHERE rs.student_id = $1
       AND t.starts_on <= $2::date AND t.ends_on >= $2::date
     LIMIT 1`,
    [studentId, input.scanDate],
  );
  if (!assignment.rows[0]) {
    throw new TenantAccessError('SCAN_ROUTE_MISMATCH', 'Student is not assigned to a route on this date');
  }
  if (caps.parent) {
    const link = await client.query(
      `SELECT 1 FROM guardians g
       JOIN student_guardian_links sg ON sg.guardian_id = g.id
       WHERE g.account_id = $1 AND sg.student_id = $2`,
      [accountId, studentId],
    );
    if (!link.rows[0] && !caps.admin) {
      throw new TenantAccessError('SCAN_FORBIDDEN', 'Guardian may only scan linked students');
    }
  }
  if (caps.student && !caps.admin) {
    const self = await client.query(`SELECT 1 FROM student_profiles WHERE id = $1 AND account_id = $2`, [
      studentId,
      accountId,
    ]);
    if (!self.rows[0]) throw new TenantAccessError('SCAN_FORBIDDEN', 'Students may only scan their own ID');
  }
  const routeId = String(assignment.rows[0].route_id);
  const hour = new Date(`${input.scanDate}T12:00:00Z`).getUTCHours();
  const nowHour = new Date().getHours();
  const leg: 'am' | 'pm' = nowHour >= 12 ? 'pm' : 'am';
  void hour;
  const last = await client.query(
    `SELECT action FROM transport_scans
     WHERE student_id = $1 AND route_id = $2 AND scan_date = $3::date AND leg = $4
     ORDER BY scanned_at DESC LIMIT 1`,
    [studentId, routeId, input.scanDate, leg],
  );
  let action: 'onboard' | 'offboard';
  if (leg === 'am') {
    action = last.rows[0]?.action === 'onboard' ? 'offboard' : 'onboard';
  } else {
    action = last.rows[0]?.action === 'onboard' ? 'offboard' : 'onboard';
  }
  const id = newId();
  await client.query(
    `INSERT INTO transport_scans (
       id, route_id, student_id, actor_account_id, scan_date, leg, action,
       client_event_id, latitude, longitude
     ) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10)`,
    [
      id,
      routeId,
      studentId,
      accountId,
      input.scanDate,
      leg,
      action,
      clientEventId,
      input.latitude?.slice(0, 24) ?? null,
      input.longitude?.slice(0, 24) ?? null,
    ],
  );
  return { id, studentId, routeId, leg, action, duplicate: false };
}

export async function createTransportIncident(
  client: PoolClient,
  accountId: string,
  input: {
    title: string;
    location: string;
    incidentDate: string;
    incidentTime: string;
    fatalityCode: string;
    supportNeeds?: string | undefined;
    otherComments?: string | undefined;
  },
) {
  await requireCap(client, accountId, 'canIncident');
  const fatality = await client.query(
    `SELECT code FROM transport_fatality_options WHERE lower(code) = lower($1)`,
    [input.fatalityCode.trim()],
  );
  if (!fatality.rows[0]) throw new TenantAccessError('FATALITY_INVALID', 'Unknown fatality option');
  if (!ISO_DATE.test(input.incidentDate)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'incidentDate must be YYYY-MM-DD');
  }
  const id = newId();
  await client.query(
    `INSERT INTO transport_incidents (
       id, title, location, incident_date, incident_time, fatality_code, support_needs, other_comments, created_by
     ) VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9)`,
    [
      id,
      input.title.trim().slice(0, 200),
      input.location.trim().slice(0, 200),
      input.incidentDate,
      requireTime(input.incidentTime, 'incidentTime'),
      String(fatality.rows[0].code),
      (input.supportNeeds ?? '').trim().slice(0, 1000),
      (input.otherComments ?? '').trim().slice(0, 2000),
      accountId,
    ],
  );
  const admins = await client.query(
    `SELECT a.id FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE r.role_id = 'school_admin' AND a.status = 'active'`,
  );
  for (const admin of admins.rows) {
    await createInAppNotification(client, {
      accountId: String(admin.id),
      kind: 'transport',
      title: 'Transport incident reported',
      body: `${input.title.trim()} at ${input.location.trim()}`,
      href: '/app/facilities/transport',
      sourceType: 'transport_incident',
      sourceId: id,
    });
  }
  await audit(client, accountId, 'transport.incident.create', 'transport_incident', id, input.title.trim());
  return { id };
}

export async function listTransportIncidents(client: PoolClient, accountId: string) {
  const caps = await transportCaps(client, accountId);
  if (!caps.canIncident) throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  const rows = await client.query(
    `SELECT i.*, a.display_name AS reporter
     FROM transport_incidents i
     JOIN school_accounts a ON a.id = i.created_by
     ORDER BY i.incident_date DESC, i.created_at DESC
     LIMIT 200`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    location: String(r.location),
    incidentDate: isoDate(r.incident_date),
    incidentTime: String(r.incident_time),
    fatalityCode: String(r.fatality_code),
    supportNeeds: String(r.support_needs ?? ''),
    otherComments: String(r.other_comments ?? ''),
    reporter: String(r.reporter),
  }));
}

export async function listAdminRecipients(client: PoolClient) {
  const rows = await client.query(
    `SELECT DISTINCT a.id, a.email_normalized, a.display_name, a.phone_e164
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE r.role_id = 'school_admin' AND a.status = 'active'`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    email: String(r.email_normalized),
    displayName: String(r.display_name),
    phoneE164: r.phone_e164 == null ? null : String(r.phone_e164).trim() || null,
  }));
}

export async function listDriverRecipients(client: PoolClient) {
  const rows = await client.query(
    `SELECT DISTINCT a.id, a.email_normalized, a.display_name, a.phone_e164
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE r.role_id = 'driver' AND a.status = 'active'`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    email: String(r.email_normalized),
    displayName: String(r.display_name),
    phoneE164: r.phone_e164 == null ? null : String(r.phone_e164).trim() || null,
  }));
}

export async function listAccountsRecipients(client: PoolClient) {
  const rows = await client.query(
    `SELECT DISTINCT a.id, a.email_normalized, a.display_name, a.phone_e164
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE r.role_id = 'accounts' AND a.status = 'active'`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    email: String(r.email_normalized),
    displayName: String(r.display_name),
    phoneE164: r.phone_e164 == null ? null : String(r.phone_e164).trim() || null,
  }));
}

export async function dueVehicleServiceReminders(client: PoolClient, todayIso: string) {
  const rows = await client.query(
    `SELECT id, plate_number, next_service_on
     FROM transport_vehicles
     WHERE next_service_on IS NOT NULL
       AND next_service_on - INTERVAL '14 days' <= $1::date
       AND next_service_on >= $1::date`,
    [todayIso],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    plateNumber: String(r.plate_number),
    nextServiceOn: isoDate(r.next_service_on),
  }));
}

export async function dueLicenseReminders(client: PoolClient, todayIso: string) {
  const rows = await client.query(
    `SELECT id, full_name, license_expiry
     FROM transport_drivers
     WHERE license_expiry IS NOT NULL
       AND license_expiry - INTERVAL '30 days' <= $1::date
       AND license_expiry >= $1::date`,
    [todayIso],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    fullName: String(r.full_name),
    licenseExpiry: isoDate(r.license_expiry),
  }));
}

export async function hasTransportReminderReceipt(
  client: PoolClient,
  kind: 'vehicle_service' | 'license_expiry',
  subjectId: string,
  fireOn: string,
  channel: 'in_app' | 'email' | 'whatsapp',
): Promise<boolean> {
  const row = await client.query(
    `SELECT 1 FROM transport_reminder_receipts
     WHERE kind = $1 AND subject_id = $2 AND fire_on = $3::date AND channel = $4`,
    [kind, subjectId, fireOn, channel],
  );
  return Boolean(row.rows[0]);
}

export async function recordTransportReminderReceipt(
  client: PoolClient,
  kind: 'vehicle_service' | 'license_expiry',
  subjectId: string,
  fireOn: string,
  channel: 'in_app' | 'email' | 'whatsapp',
): Promise<void> {
  await client.query(
    `INSERT INTO transport_reminder_receipts (id, kind, subject_id, fire_on, channel)
     VALUES ($1,$2,$3,$4::date,$5)
     ON CONFLICT DO NOTHING`,
    [newId(), kind, subjectId, fireOn, channel],
  );
}

export async function recordSosEvent(
  client: PoolClient,
  accountId: string,
  input: { latitude?: string | null | undefined; longitude?: string | null | undefined; smsStatus: string },
) {
  await requireCap(client, accountId, 'canSos');
  const id = newId();
  await client.query(
    `INSERT INTO transport_sos_events (id, actor_account_id, latitude, longitude, sms_status)
     VALUES ($1,$2,$3,$4,$5)`,
    [
      id,
      accountId,
      input.latitude?.slice(0, 24) ?? null,
      input.longitude?.slice(0, 24) ?? null,
      input.smsStatus.slice(0, 40),
    ],
  );
  return { id };
}

export async function mapsDestinationForDriver(client: PoolClient, accountId: string) {
  await requireCap(client, accountId, 'canOwnBio');
  const row = await client.query(
    `SELECT r.id, r.name
     FROM transport_routes r
     JOIN transport_drivers d ON d.id = r.driver_id
     WHERE d.account_id = $1
     ORDER BY r.name
     LIMIT 1`,
    [accountId],
  );
  if (!row.rows[0]) throw new TenantAccessError('ROUTE_NOT_ASSIGNED', 'No route assigned');
  const stops = await client.query(
    `SELECT name FROM transport_stops WHERE route_id = $1 ORDER BY sequence_no`,
    [row.rows[0].id],
  );
  const names = stops.rows.map((s) => String(s.name));
  const dest = names.length ? names.join(' to ') : String(row.rows[0].name);
  return {
    routeId: String(row.rows[0].id),
    query: dest,
    mapsUrl: `https://maps.google.com/?daddr=${encodeURIComponent(dest)}`,
  };
}

export async function transportContext(client: PoolClient, accountId: string) {
  const caps = await transportCaps(client, accountId);
  if (
    !caps.admin &&
    !caps.driver &&
    !caps.coordinator &&
    !caps.formTeacher &&
    !caps.parent &&
    !caps.student &&
    !caps.accounts
  ) {
    throw new TenantAccessError('TRANSPORT_FORBIDDEN', 'Not allowed');
  }
  const years = await client.query(`SELECT id, name FROM academic_years ORDER BY starts_on DESC`);
  const terms = await client.query(
    `SELECT id, academic_year_id, name, starts_on, ends_on FROM academic_terms ORDER BY starts_on DESC`,
  );
  const sos = caps.canSos || caps.admin ? await sosReadiness(client, accountId) : null;
  return {
    caps,
    sos,
    years: years.rows.map((y) => ({ id: String(y.id), name: String(y.name) })),
    terms: terms.rows.map((t) => ({
      id: String(t.id),
      academicYearId: String(t.academic_year_id),
      name: String(t.name),
      startsOn: isoDate(t.starts_on),
      endsOn: isoDate(t.ends_on),
    })),
    fatalities: await listFatalityOptions(client),
  };
}
