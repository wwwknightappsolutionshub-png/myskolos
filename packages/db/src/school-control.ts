import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { normalizeFeePaymentRecordRoles } from './fee-sod.js';
import { accountHasRole } from './school-setup.js';
import { STAFF_DIRECTORY_ROLES, createStaffProfile, staffProfileForAccount } from './staff.js';

export type AdmissionMode = 'school' | 'class' | 'random';
export type FieldAsk = 'off' | 'optional' | 'required';

export const DEFAULT_ADMISSION_FIELDS: Record<string, FieldAsk> = {
  middleName: 'optional',
  previousSchool: 'optional',
  previousClass: 'optional',
  homeAddress: 'optional',
  religion: 'off',
  stateOfOrigin: 'off',
  medicalNeeds: 'optional',
  secondGuardian: 'off',
  photo: 'optional',
  birthCert: 'optional',
  lastReport: 'off',
};

export type SchoolControlSettings = {
  admissionAuto: boolean;
  admissionMode: AdmissionMode;
  admissionFormat: string;
  notifyEmail: boolean;
  notifySms: boolean;
  notifyPush: boolean;
  smsSenderName: string | null;
  smsSenderStatus: 'none' | 'requested';
  admissionsOnline: boolean;
  admissionsIntro: string;
  admissionsNotifySms: boolean;
  admissionsCopyEmail: string | null;
  admissionsOfferLetter: string;
  admissionsOpenGradeIds: string[];
  admissionsFields: Record<string, FieldAsk>;
  principalAccountIds: string[];
  headTeacherAccountIds: string[];
  inboxOfficerAccountIds: string[];
  admissionsOfficerAccountIds: string[];
  extraQuestions: string[];
  extraDocuments: string[];
  dataProtectionConfirmedAt: string | null;
  dataProtectionConfirmedByName: string | null;
  reportPositionPrint: boolean;
  reportPositionFamilies: boolean;
  behaviourPointsEnabled: boolean;
  weeklyUpdatesEnabled: boolean;
  whatsappSchoolEnabled: boolean;
  feePaymentRecordRoles: string[];
};

export type SchoolControlPatch = Partial<{
  admissionAuto: boolean;
  admissionMode: AdmissionMode;
  admissionFormat: string;
  notifyEmail: boolean;
  notifySms: boolean;
  smsSenderName: string | null;
  requestSmsSender: boolean;
  admissionsOnline: boolean;
  admissionsIntro: string;
  admissionsNotifySms: boolean;
  admissionsCopyEmail: string | null;
  admissionsOfferLetter: string;
  admissionsOpenGradeIds: string[];
  admissionsFields: Record<string, FieldAsk>;
  principalAccountIds: string[];
  headTeacherAccountIds: string[];
  inboxOfficerAccountIds: string[];
  admissionsOfficerAccountIds: string[];
  extraQuestions: string[];
  extraDocuments: string[];
  reportPositionPrint: boolean;
  reportPositionFamilies: boolean;
  behaviourPointsEnabled: boolean;
  weeklyUpdatesEnabled: boolean;
  notifyPush: boolean;
  whatsappSchoolEnabled: boolean;
  feePaymentRecordRoles: string[];
}>;

function asLabels(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v).trim()).filter((v) => v.length > 0 && v.length <= 120).slice(0, 20);
}

function asIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v)).filter((v) => /^[0-9a-f-]{36}$/i.test(v));
}

function asFields(value: unknown): Record<string, FieldAsk> {
  const out: Record<string, FieldAsk> = { ...DEFAULT_ADMISSION_FIELDS };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === 'off' || v === 'optional' || v === 'required') out[k] = v;
  }
  return out;
}

function mapSettings(r: Record<string, unknown>): SchoolControlSettings {
  return {
    admissionAuto: Boolean(r.admission_auto),
    admissionMode: (r.admission_mode as AdmissionMode) || 'school',
    admissionFormat: String(r.admission_format || '{YYYY}/{NNNN}'),
    notifyEmail: Boolean(r.notify_email),
    notifySms: Boolean(r.notify_sms),
    notifyPush: Boolean(r.notify_push),
    whatsappSchoolEnabled: Boolean(r.whatsapp_school_enabled),
    smsSenderName: r.sms_sender_name == null ? null : String(r.sms_sender_name),
    smsSenderStatus: r.sms_sender_status === 'requested' ? 'requested' : 'none',
    admissionsOnline: Boolean(r.admissions_online),
    admissionsIntro: String(r.admissions_intro ?? ''),
    admissionsNotifySms: Boolean(r.admissions_notify_sms),
    admissionsCopyEmail: r.admissions_copy_email == null ? null : String(r.admissions_copy_email),
    admissionsOfferLetter: String(r.admissions_offer_letter ?? ''),
    admissionsOpenGradeIds: asIds(r.admissions_open_grade_ids),
    admissionsFields: asFields(r.admissions_fields),
    principalAccountIds: asIds(r.principal_account_ids),
    headTeacherAccountIds: asIds(r.head_teacher_account_ids),
    inboxOfficerAccountIds: asIds(r.inbox_officer_account_ids),
    admissionsOfficerAccountIds: asIds(r.admissions_officer_account_ids),
    extraQuestions: asLabels(r.extra_questions),
    extraDocuments: asLabels(r.extra_documents),
    dataProtectionConfirmedAt: r.data_protection_confirmed_at
      ? new Date(String(r.data_protection_confirmed_at)).toISOString()
      : null,
    dataProtectionConfirmedByName:
      r.data_protection_confirmed_by_name == null
        ? null
        : String(r.data_protection_confirmed_by_name),
    reportPositionPrint: r.report_position_print !== false,
    reportPositionFamilies: Boolean(r.report_position_families),
    behaviourPointsEnabled: Boolean(r.behaviour_points_enabled),
    weeklyUpdatesEnabled: Boolean(r.weekly_updates_enabled),
    feePaymentRecordRoles:
      r.fee_payment_record_roles != null
        ? normalizeFeePaymentRecordRoles(r.fee_payment_record_roles)
        : ['bursar', 'accounts'],
  };
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
}

export async function getSchoolChannelActivation(client: PoolClient): Promise<{
  email: boolean;
  sms: boolean;
  whatsapp: boolean;
  webPush: boolean;
}> {
  const settings = await getSchoolControlSettings(client);
  return {
    email: settings.notifyEmail,
    sms: settings.notifySms,
    whatsapp: settings.whatsappSchoolEnabled,
    webPush: settings.notifyPush,
  };
}

export async function getSchoolControlSettings(client: PoolClient): Promise<SchoolControlSettings> {
  await client.query(`INSERT INTO school_control_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  const row = await client.query(
    `SELECT s.*, a.display_name AS data_protection_confirmed_by_name
     FROM school_control_settings s
     LEFT JOIN school_accounts a ON a.id = s.data_protection_confirmed_by
     WHERE s.id = 1`,
  );
  return mapSettings(row.rows[0] as Record<string, unknown>);
}

export async function patchSchoolControlSettings(
  client: PoolClient,
  accountId: string,
  patch: SchoolControlPatch,
): Promise<SchoolControlSettings> {
  await requireAdmin(client, accountId);
  const current = await getSchoolControlSettings(client);
  const next: SchoolControlSettings = {
    ...current,
    admissionAuto: patch.admissionAuto ?? current.admissionAuto,
    admissionMode: patch.admissionMode ?? current.admissionMode,
    admissionFormat: (patch.admissionFormat ?? current.admissionFormat).trim().slice(0, 80) || '{YYYY}/{NNNN}',
    notifyEmail: patch.notifyEmail ?? current.notifyEmail,
    notifySms: patch.notifySms ?? current.notifySms,
    notifyPush: patch.notifyPush ?? current.notifyPush,
    whatsappSchoolEnabled: patch.whatsappSchoolEnabled ?? current.whatsappSchoolEnabled,
    smsSenderName:
      patch.smsSenderName === undefined ? current.smsSenderName : patch.smsSenderName?.trim().slice(0, 11) || null,
    smsSenderStatus: patch.requestSmsSender ? 'requested' : current.smsSenderStatus,
    admissionsOnline: patch.admissionsOnline ?? current.admissionsOnline,
    admissionsIntro: patch.admissionsIntro ?? current.admissionsIntro,
    admissionsNotifySms: patch.admissionsNotifySms ?? current.admissionsNotifySms,
    admissionsCopyEmail:
      patch.admissionsCopyEmail === undefined
        ? current.admissionsCopyEmail
        : patch.admissionsCopyEmail?.trim().slice(0, 254) || null,
    admissionsOfferLetter: patch.admissionsOfferLetter ?? current.admissionsOfferLetter,
    admissionsOpenGradeIds: patch.admissionsOpenGradeIds ?? current.admissionsOpenGradeIds,
    admissionsFields: patch.admissionsFields
      ? { ...DEFAULT_ADMISSION_FIELDS, ...patch.admissionsFields }
      : current.admissionsFields,
    principalAccountIds: patch.principalAccountIds ?? current.principalAccountIds,
    headTeacherAccountIds: patch.headTeacherAccountIds ?? current.headTeacherAccountIds,
    inboxOfficerAccountIds: patch.inboxOfficerAccountIds ?? current.inboxOfficerAccountIds,
    admissionsOfficerAccountIds: patch.admissionsOfficerAccountIds ?? current.admissionsOfficerAccountIds,
    extraQuestions: patch.extraQuestions ?? current.extraQuestions,
    extraDocuments: patch.extraDocuments ?? current.extraDocuments,
    reportPositionPrint: patch.reportPositionPrint ?? current.reportPositionPrint,
    reportPositionFamilies: patch.reportPositionFamilies ?? current.reportPositionFamilies,
    behaviourPointsEnabled: patch.behaviourPointsEnabled ?? current.behaviourPointsEnabled,
    weeklyUpdatesEnabled: patch.weeklyUpdatesEnabled ?? current.weeklyUpdatesEnabled,
    feePaymentRecordRoles: patch.feePaymentRecordRoles
      ? normalizeFeePaymentRecordRoles(patch.feePaymentRecordRoles)
      : current.feePaymentRecordRoles,
  };
  if (!['school', 'class', 'random'].includes(next.admissionMode)) {
    throw new TenantAccessError('CONTROL_INVALID', 'invalid admission mode');
  }
  if (next.smsSenderName && !/^[A-Z0-9]{3,11}$/i.test(next.smsSenderName)) {
    throw new TenantAccessError(
      'CONTROL_INVALID',
      'SMS sender name must be 3–11 letters or numbers, with at least one letter and no spaces',
    );
  }
  if (next.smsSenderName && !/[A-Za-z]/.test(next.smsSenderName)) {
    throw new TenantAccessError('CONTROL_INVALID', 'SMS sender name needs at least one letter');
  }
  if (patch.principalAccountIds) {
    await assertAppointedStaffAccounts(client, next.principalAccountIds, 'principal');
  }
  if (patch.headTeacherAccountIds) {
    await assertAppointedStaffAccounts(client, next.headTeacherAccountIds, 'head teacher');
  }
  if (patch.inboxOfficerAccountIds) {
    await assertAppointedStaffAccounts(client, next.inboxOfficerAccountIds, 'inbox officer');
  }
  await client.query(
    `UPDATE school_control_settings SET
       admission_auto = $1, admission_mode = $2, admission_format = $3,
       notify_email = $4, notify_sms = $5, notify_push = $26,
       whatsapp_school_enabled = $27,
       sms_sender_name = $6, sms_sender_status = $7,
       admissions_online = $8, admissions_intro = $9, admissions_notify_sms = $10,
       admissions_copy_email = $11, admissions_offer_letter = $12,
       admissions_open_grade_ids = $13::jsonb, admissions_fields = $14::jsonb,
       principal_account_ids = $15::jsonb, head_teacher_account_ids = $16::jsonb,
       inbox_officer_account_ids = $17::jsonb,
       admissions_officer_account_ids = $18::jsonb,
       extra_questions = $19::jsonb,
       extra_documents = $20::jsonb,
       report_position_print = $21,
       report_position_families = $22,
       behaviour_points_enabled = $23,
       weekly_updates_enabled = $24,
       fee_payment_record_roles = $28::jsonb,
       updated_at = now(), updated_by = $25
     WHERE id = 1`,
    [
      next.admissionAuto,
      next.admissionMode,
      next.admissionFormat,
      next.notifyEmail,
      next.notifySms,
      next.smsSenderName,
      next.smsSenderStatus,
      next.admissionsOnline,
      next.admissionsIntro.slice(0, 4000),
      next.admissionsNotifySms,
      next.admissionsCopyEmail,
      next.admissionsOfferLetter.slice(0, 8000),
      JSON.stringify(next.admissionsOpenGradeIds),
      JSON.stringify(next.admissionsFields),
      JSON.stringify(next.principalAccountIds),
      JSON.stringify(next.headTeacherAccountIds),
      JSON.stringify(next.inboxOfficerAccountIds),
      JSON.stringify(next.admissionsOfficerAccountIds),
      JSON.stringify(next.extraQuestions),
      JSON.stringify(next.extraDocuments),
      next.reportPositionPrint,
      next.reportPositionFamilies,
      next.behaviourPointsEnabled,
      next.weeklyUpdatesEnabled,
      accountId,
      next.notifyPush,
      next.whatsappSchoolEnabled,
      JSON.stringify(next.feePaymentRecordRoles),
    ],
  );
  return getSchoolControlSettings(client);
}

export async function previewAdmissionNumber(client: PoolClient): Promise<{
  auto: boolean;
  mode: AdmissionMode;
  format: string;
  nextSample: string;
}> {
  const s = await getSchoolControlSettings(client);
  const year = String(new Date().getUTCFullYear());
  const seq = await client.query<{ n: string }>(
    `SELECT COALESCE((SELECT next_value::text FROM identifier_sequences WHERE kind = 'student' AND year_key = $1), '1') AS n`,
    [year],
  );
  const n = Number(seq.rows[0]?.n ?? 1);
  const sample = formatAdmissionNumber(s.admissionFormat, { year, n, classCode: 'JSS1' });
  return { auto: s.admissionAuto, mode: s.admissionMode, format: s.admissionFormat, nextSample: sample };
}

export function formatAdmissionNumber(
  format: string,
  parts: { year: string; n: number; classCode?: string },
): string {
  const nnnn = String(parts.n).padStart(4, '0');
  return format
    .replaceAll('{YYYY}', parts.year)
    .replaceAll('{YY}', parts.year.slice(-2))
    .replaceAll('{CLASS}', parts.classCode ?? 'CLASS')
    .replaceAll('{NNNN}', nnnn)
    .replaceAll('{NNN}', String(parts.n).padStart(3, '0'))
    .replaceAll('{NN}', String(parts.n).padStart(2, '0'));
}

export async function countEnrolledStudents(client: PoolClient): Promise<number> {
  const row = await client.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM student_enrolments WHERE status = 'enrolled'`,
  );
  return Number(row.rows[0]?.c ?? 0);
}

export async function getOwnControlProfile(
  client: PoolClient,
  accountId: string,
): Promise<{ staffProfileId: string | null; hasBvn: boolean; photoDocumentId: string | null }> {
  const row = await client.query<{ id: string; photo_document_id: string | null }>(
    `SELECT id, photo_document_id FROM staff_profiles WHERE account_id = $1`,
    [accountId],
  );
  const r = row.rows[0];
  if (!r) return { staffProfileId: null, hasBvn: false, photoDocumentId: null };
  return {
    staffProfileId: String(r.id),
    hasBvn: false,
    photoDocumentId: r.photo_document_id == null ? null : String(r.photo_document_id),
  };
}

export function namesFromDisplayName(displayName: string): { givenName: string; familyName: string } {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { givenName: 'School', familyName: 'Owner' };
  if (parts.length === 1) return { givenName: parts[0]!, familyName: 'Staff' };
  return { givenName: parts[0]!, familyName: parts.slice(1).join(' ') };
}

export async function ensureOwnStaffProfile(
  client: PoolClient,
  accountId: string,
): Promise<{ id: string }> {
  await requireAdmin(client, accountId);
  const existing = await staffProfileForAccount(client, accountId);
  if (existing) return { id: existing.id };
  const account = await client.query<{ display_name: string }>(
    `SELECT display_name FROM school_accounts WHERE id = $1`,
    [accountId],
  );
  if (!account.rows[0]) throw new TenantAccessError('ACCOUNT_NOT_FOUND', 'account not found');
  const names = namesFromDisplayName(String(account.rows[0].display_name));
  const created = await createStaffProfile(client, accountId, {
    givenName: names.givenName,
    familyName: names.familyName,
    accountId,
    jobTitle: 'School owner',
  });
  return { id: created.id };
}

export async function setLinkedStaffPhoto(
  client: PoolClient,
  accountId: string,
  documentIdRaw: string,
): Promise<{ staffProfileId: string; photoDocumentId: string }> {
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff) {
    throw new TenantAccessError(
      'PORTAL_STAFF_REQUIRED',
      'Staff portal needs a linked staff directory profile.',
    );
  }
  if (!/^[0-9a-f-]{36}$/i.test(documentIdRaw)) {
    throw new TenantAccessError('DOC_INVALID', 'document is required');
  }
  const doc = await client.query<{
    id: string;
    lifecycle: string;
    owner_type: string;
    owner_id: string | null;
    detected_mime: string;
  }>(
    `SELECT id, lifecycle, owner_type, owner_id, detected_mime
     FROM school_documents WHERE id = $1`,
    [documentIdRaw],
  );
  const row = doc.rows[0];
  if (!row) throw new TenantAccessError('DOC_NOT_FOUND', 'document not found');
  if (row.lifecycle !== 'accepted') {
    throw new TenantAccessError('DOC_NOT_ACCEPTED', 'Photo was not accepted by the file scanner');
  }
  if (row.owner_type !== 'staff' || String(row.owner_id) !== staff.id) {
    throw new TenantAccessError('DOC_OWNER_INVALID', 'document is not a staff photo for this person');
  }
  if (!/^image\/(png|jpeg|webp)$/.test(String(row.detected_mime))) {
    throw new TenantAccessError('DOC_INVALID', 'Choose a PNG, JPEG, or WebP image.');
  }
  await client.query(
    `UPDATE staff_profiles SET photo_document_id = $2, updated_at = now() WHERE id = $1`,
    [staff.id, row.id],
  );
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1, $2, 'staff.photo.set', 'staff_profile', $3, 'Own staff photo saved')`,
    [newId(), accountId, staff.id],
  );
  return { staffProfileId: staff.id, photoDocumentId: String(row.id) };
}

export async function setOwnStaffPhoto(
  client: PoolClient,
  accountId: string,
  documentIdRaw: string,
): Promise<{ staffProfileId: string; photoDocumentId: string }> {
  await requireAdmin(client, accountId);
  await ensureOwnStaffProfile(client, accountId);
  return setLinkedStaffPhoto(client, accountId, documentIdRaw);
}

export async function setOwnBvn(
  _client: PoolClient,
  _accountId: string,
  _bvn: string,
): Promise<void> {
  throw new TenantAccessError(
    'BVN_PROHIBITED',
    'Bank Verification Number collection is not allowed',
  );
}

export async function revealOwnBvn(
  _client: PoolClient,
  _accountId: string,
): Promise<{ bvn: string }> {
  throw new TenantAccessError(
    'BVN_PROHIBITED',
    'Bank Verification Number collection is not allowed',
  );
}

async function assertAppointedStaffAccounts(
  client: PoolClient,
  ids: string[],
  label: string,
): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length !== ids.length) {
    throw new TenantAccessError('CONTROL_INVALID', `Duplicate ${label} selection`);
  }
  if (unique.length === 0) return;
  const rows = await client.query<{ id: string }>(
    `SELECT DISTINCT a.id
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE a.id = ANY($1::uuid[])
       AND a.status = 'active'
       AND r.role_id = ANY($2::text[])`,
    [unique, [...STAFF_DIRECTORY_ROLES]],
  );
  if (rows.rows.length !== unique.length) {
    throw new TenantAccessError('CONTROL_INVALID', `${label} must be an active staff account`);
  }
}

export async function listStaffDirectoryForControl(
  client: PoolClient,
): Promise<Array<{ id: string; displayName: string; email: string; isOwner: boolean }>> {
  const rows = await client.query<{
    id: string;
    display_name: string;
    email_normalized: string;
    roles: string;
  }>(
    `SELECT a.id, a.display_name, a.email_normalized,
            coalesce((SELECT string_agg(r.role_id, ',') FROM account_roles r WHERE r.account_id = a.id), '') AS roles
     FROM school_accounts a
     WHERE a.status IN ('active', 'invited')
       AND EXISTS (
         SELECT 1 FROM account_roles r
         WHERE r.account_id = a.id AND r.role_id = ANY($1::text[])
       )
     ORDER BY a.display_name`,
    [[...STAFF_DIRECTORY_ROLES]],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    displayName: String(r.display_name),
    email: String(r.email_normalized),
    isOwner: String(r.roles).split(',').includes('school_admin'),
  }));
}

export function parentConsentLetter(schoolName: string): string {
  const name = schoolName.trim() || 'This school';
  return [
    'Dear Parent or Guardian,',
    '',
    `How ${name} looks after your child’s information`,
    '',
    `${name} uses MySkolOS, a school management system, to keep student records and to keep in touch with families.`,
    '',
    'What we keep: your child’s name, class, date of birth and photo; attendance, results and report cards; fees and payments; and, where you give it to us, health information such as allergies, medicines and vaccinations so we can care for your child at school. We also keep your name, phone number and email so we can contact you.',
    '',
    'Why: to teach and care for your child, to keep you informed about their progress, attendance and fees, and to run the school.',
    '',
    'Who can see it: only staff who need it for their work, and you. MySkolOS stores the information for us, in Nigeria, and does not use it for other schools or for advertising.',
    '',
    'How long: while your child is enrolled, and afterwards as the law requires for school records.',
    '',
    'Your choices: you may ask to see, correct or delete information we hold, subject to what the school must keep by law. Health information is kept only with your separate consent.',
    '',
    'Please sign below to confirm you have read this letter and you consent to the school keeping your child’s details and, separately, health information for care at school.',
    '',
    'Parent / guardian name: ____________________________',
    'Signature: ________________    Date: ________________',
  ].join('\n');
}

export async function confirmDataProtection(
  client: PoolClient,
  accountId: string,
): Promise<SchoolControlSettings> {
  await requireAdmin(client, accountId);
  await getSchoolControlSettings(client);
  await client.query(
    `UPDATE school_control_settings
     SET data_protection_confirmed_at = now(),
         data_protection_confirmed_by = $1,
         updated_at = now(),
         updated_by = $1
     WHERE id = 1`,
    [accountId],
  );
  return getSchoolControlSettings(client);
}

export type BehaviourPointCategory = {
  id: string;
  kind: 'commendation' | 'concern';
  name: string;
  points: number;
};

export async function listBehaviourPointCategories(
  client: PoolClient,
): Promise<BehaviourPointCategory[]> {
  const rows = await client.query<{ id: string; kind: string; name: string; points: number }>(
    `SELECT id, kind, name, points FROM behaviour_point_categories
     ORDER BY kind ASC, name ASC`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    kind: r.kind === 'concern' ? 'concern' : 'commendation',
    name: String(r.name),
    points: Number(r.points),
  }));
}

export async function createBehaviourPointCategory(
  client: PoolClient,
  accountId: string,
  input: { kind: string; name: string; points: number },
): Promise<BehaviourPointCategory> {
  await requireAdmin(client, accountId);
  const kind = input.kind === 'concern' ? 'concern' : 'commendation';
  const name = input.name.replace(/\s+/g, ' ').trim().slice(0, 80);
  const points = Number(input.points);
  if (!name) throw new TenantAccessError('CONTROL_INVALID', 'Category name is required');
  if (!Number.isInteger(points) || points < 1 || points > 10) {
    throw new TenantAccessError('CONTROL_INVALID', 'Points must be a whole number from 1 to 10');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO behaviour_point_categories (id, kind, name, points, created_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, kind, name, points, accountId],
    );
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === '23505') {
      throw new TenantAccessError('CONTROL_INVALID', 'That category already exists');
    }
    throw err;
  }
  const created = (await listBehaviourPointCategories(client)).find((c) => c.id === id);
  if (!created) throw new TenantAccessError('CONTROL_INVALID', 'Category was not saved');
  return created;
}

export function resolveBehaviourPointsForRecord(input: {
  enabled: boolean;
  recordKind: 'commendation' | 'concern';
  category: BehaviourPointCategory | null;
}): { categoryId: string | null; points: number | null; categoryName: string | null } {
  if (!input.enabled) {
    return { categoryId: null, points: null, categoryName: null };
  }
  if (!input.category) {
    throw new TenantAccessError(
      'BEHAVIOUR_CATEGORY',
      'Choose a behaviour category when points are on',
    );
  }
  if (input.category.kind !== input.recordKind) {
    throw new TenantAccessError(
      'BEHAVIOUR_CATEGORY',
      'That category does not match commendation or concern',
    );
  }
  return {
    categoryId: input.category.id,
    points: input.category.points,
    categoryName: input.category.name,
  };
}

export async function deleteBehaviourPointCategory(
  client: PoolClient,
  accountId: string,
  categoryId: string,
): Promise<void> {
  await requireAdmin(client, accountId);
  const result = await client.query(`DELETE FROM behaviour_point_categories WHERE id = $1`, [
    categoryId,
  ]);
  if ((result.rowCount ?? 0) === 0) {
    throw new TenantAccessError('CONTROL_INVALID', 'Category not found');
  }
}
