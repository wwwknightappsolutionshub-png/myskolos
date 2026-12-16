import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { createInAppNotification } from './messaging.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NG_ACCOUNT = /^\d{10}$/;
const PAYMENT_SETUP_ENTITY_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0042';

function requireUuid(value: string, field: string): string {
  const v = String(value ?? '').trim();
  if (!UUID_RE.test(v)) {
    throw new TenantAccessError('VALIDATION_ERROR', `${field} must be a UUID`);
  }
  return v;
}

function requireAccount(value: string, field: string): string {
  const digits = String(value ?? '')
    .replace(/\D/g, '')
    .slice(0, 10);
  if (!NG_ACCOUNT.test(digits)) {
    throw new TenantAccessError(
      'VALIDATION_ERROR',
      `${field}: Nigerian account numbers are exactly 10 digits`,
    );
  }
  return digits;
}

function requireText(value: string | null | undefined, field: string, max: number): string {
  const cleaned = String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
  if (!cleaned) {
    throw new TenantAccessError('VALIDATION_ERROR', `${field} is required`);
  }
  return cleaned;
}

export type SchoolPaymentSetup = {
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
  showToParents: boolean;
  businessName: string | null;
  requestBank: string | null;
  requestAccountNumber: string | null;
  requestAccountName: string | null;
  financeContact: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  requestStatus: 'not_submitted' | 'submitted';
  submittedAt: string | null;
  submittedBy: string | null;
  updatedAt: string | null;
  connected: boolean;
  connectionLabel: 'Card payments not set up' | 'Bank request submitted. Card payments are not live.';
  paystackSubaccountCode: string | null;
  acceptPaystack: boolean;
};

export type PlatformPaymentSetupRequest = {
  id: string;
  tenantId: string;
  schoolName: string;
  tenantSlug: string;
  submittedByEmail: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  showToParents: boolean;
  businessName: string;
  requestBank: string;
  requestAccountNumber: string;
  requestAccountName: string;
  financeContact: string;
  contactEmail: string;
  contactPhone: string;
  status: 'submitted' | 'acknowledged' | 'in_progress' | 'completed' | 'declined';
  operatorNotes: string | null;
  actedBy: string | null;
  actedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function mapSchool(row: Record<string, unknown> | undefined): SchoolPaymentSetup {
  const status = row?.request_status === 'submitted' ? 'submitted' : 'not_submitted';
  const connected = status === 'submitted';
  return {
    bankName: row?.bank_name == null ? null : String(row.bank_name),
    accountName: row?.account_name == null ? null : String(row.account_name),
    accountNumber: row?.account_number == null ? null : String(row.account_number),
    showToParents: Boolean(row?.show_to_parents),
    businessName: row?.business_name == null ? null : String(row.business_name),
    requestBank: row?.request_bank == null ? null : String(row.request_bank),
    requestAccountNumber:
      row?.request_account_number == null ? null : String(row.request_account_number),
    requestAccountName: row?.request_account_name == null ? null : String(row.request_account_name),
    financeContact: row?.finance_contact == null ? null : String(row.finance_contact),
    contactEmail: row?.contact_email == null ? null : String(row.contact_email),
    contactPhone: row?.contact_phone == null ? null : String(row.contact_phone),
    requestStatus: status,
    submittedAt: row?.submitted_at ? new Date(String(row.submitted_at)).toISOString() : null,
    submittedBy: row?.submitted_by == null ? null : String(row.submitted_by),
    updatedAt: row?.updated_at ? new Date(String(row.updated_at)).toISOString() : null,
    connected,
    connectionLabel: connected
      ? 'Bank request submitted. Card payments are not live.'
      : 'Card payments not set up',
    paystackSubaccountCode:
      row?.paystack_subaccount_code == null ? null : String(row.paystack_subaccount_code),
    acceptPaystack: Boolean(row?.accept_paystack),
  };
}

function mapPlatform(row: Record<string, unknown>): PlatformPaymentSetupRequest {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    schoolName: String(row.school_name),
    tenantSlug: String(row.tenant_slug),
    submittedByEmail: String(row.submitted_by_email),
    bankName: String(row.bank_name),
    accountName: String(row.account_name),
    accountNumber: String(row.account_number),
    showToParents: Boolean(row.show_to_parents),
    businessName: String(row.business_name),
    requestBank: String(row.request_bank),
    requestAccountNumber: String(row.request_account_number),
    requestAccountName: String(row.request_account_name),
    financeContact: String(row.finance_contact),
    contactEmail: String(row.contact_email),
    contactPhone: String(row.contact_phone),
    status: row.status as PlatformPaymentSetupRequest['status'],
    operatorNotes: row.operator_notes == null ? null : String(row.operator_notes),
    actedBy: row.acted_by == null ? null : String(row.acted_by),
    actedAt: row.acted_at ? new Date(String(row.acted_at)).toISOString() : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

async function requireFinanceViewer(client: PoolClient, accountId: string): Promise<void> {
  const ok =
    (await accountHasRole(client, accountId, 'school_admin')) ||
    (await accountHasRole(client, accountId, 'bursar')) ||
    (await accountHasRole(client, accountId, 'accounts'));
  if (!ok) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin, bursar, or accounts required');
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  const ok = await accountHasRole(client, accountId, 'school_admin');
  if (!ok) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
}

async function audit(
  client: PoolClient,
  accountId: string,
  action: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), accountId, action, 'school_payment_setup', PAYMENT_SETUP_ENTITY_ID, summary],
  );
}

export async function getSchoolPaymentSetup(
  client: PoolClient,
  accountId: string,
): Promise<SchoolPaymentSetup> {
  requireUuid(accountId, 'accountId');
  await requireFinanceViewer(client, accountId);
  const result = await client.query(`SELECT * FROM school_payment_setup WHERE id = 1`);
  return mapSchool(result.rows[0] as Record<string, unknown> | undefined);
}

export async function saveSchoolBankDetails(
  client: PoolClient,
  accountId: string,
  input: {
    bankName: string;
    accountName: string;
    accountNumber: string;
    showToParents?: boolean;
  },
): Promise<SchoolPaymentSetup> {
  requireUuid(accountId, 'accountId');
  await requireAdmin(client, accountId);
  const bankName = requireText(input.bankName, 'bankName', 120);
  const accountName = requireText(input.accountName, 'accountName', 160);
  const accountNumber = requireAccount(input.accountNumber, 'accountNumber');
  const showToParents = Boolean(input.showToParents);
  await client.query(
    `INSERT INTO school_payment_setup
       (id, bank_name, account_name, account_number, show_to_parents, updated_at)
     VALUES (1, $1, $2, $3, $4, now())
     ON CONFLICT (id) DO UPDATE SET
       bank_name = EXCLUDED.bank_name,
       account_name = EXCLUDED.account_name,
       account_number = EXCLUDED.account_number,
       show_to_parents = EXCLUDED.show_to_parents,
       updated_at = now()`,
    [bankName, accountName, accountNumber, showToParents],
  );
  await audit(
    client,
    accountId,
    'payment_setup.bank_saved',
    `Bank details saved (${bankName} …${accountNumber.slice(-4)})`,
  );
  return getSchoolPaymentSetup(client, accountId);
}

export async function savePaystackConnection(
  client: PoolClient,
  accountId: string,
  input: { paystackSubaccountCode?: string | null; acceptPaystack?: boolean },
): Promise<SchoolPaymentSetup> {
  requireUuid(accountId, 'accountId');
  await requireAdmin(client, accountId);
  const current = await getSchoolPaymentSetup(client, accountId);
  const raw = input.paystackSubaccountCode === undefined
    ? current.paystackSubaccountCode
    : String(input.paystackSubaccountCode ?? '').trim();
  const code = raw ? raw.slice(0, 40) : null;
  if (code && !/^ACCT_[A-Za-z0-9_]{4,32}$/.test(code)) {
    throw new TenantAccessError(
      'VALIDATION_ERROR',
      'Paystack subaccount code looks like ACCT_ followed by letters or numbers',
    );
  }
  const accept = input.acceptPaystack === true;
  await client.query(
    `INSERT INTO school_payment_setup (id, paystack_subaccount_code, accept_paystack, updated_at)
     VALUES (1, $1, $2, now())
     ON CONFLICT (id) DO UPDATE SET
       paystack_subaccount_code = EXCLUDED.paystack_subaccount_code,
       accept_paystack = EXCLUDED.accept_paystack,
       updated_at = now()`,
    [code, accept],
  );
  await audit(
    client,
    accountId,
    'payment_setup.paystack_saved',
    code ? `Subaccount ${code} accept=${accept}` : 'Paystack code cleared',
  );
  return getSchoolPaymentSetup(client, accountId);
}

export type SubmitPaymentSetupInput = {
  tenantId: string;
  tenantSlug: string;
  schoolName: string;
  submittedByEmail: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  showToParents?: boolean;
  businessName: string;
  requestBank: string;
  requestAccountNumber: string;
  requestAccountName: string;
  financeContact: string;
  contactEmail: string;
  contactPhone: string;
};

export async function submitSchoolPaymentSetupRequest(
  client: PoolClient,
  controlPool: Pool,
  accountId: string,
  input: SubmitPaymentSetupInput,
): Promise<SchoolPaymentSetup> {
  requireUuid(accountId, 'accountId');
  const tenantId = requireUuid(input.tenantId, 'tenantId');
  await requireAdmin(client, accountId);

  const bankName = requireText(input.bankName, 'bankName', 120);
  const accountName = requireText(input.accountName, 'accountName', 160);
  const accountNumber = requireAccount(input.accountNumber, 'accountNumber');
  const showToParents = Boolean(input.showToParents);
  const businessName = requireText(input.businessName, 'businessName', 160);
  const requestBank = requireText(input.requestBank, 'requestBank', 120);
  const requestAccountNumber = requireAccount(input.requestAccountNumber, 'requestAccountNumber');
  const requestAccountName = requireText(input.requestAccountName, 'requestAccountName', 160);
  const financeContact = requireText(input.financeContact, 'financeContact', 160);
  const contactEmail = requireText(input.contactEmail, 'contactEmail', 254).toLowerCase();
  const contactPhone = requireText(input.contactPhone, 'contactPhone', 40);
  const schoolName = requireText(input.schoolName, 'schoolName', 200);
  const tenantSlug = requireText(input.tenantSlug, 'tenantSlug', 80);
  const submittedByEmail = requireText(input.submittedByEmail, 'submittedByEmail', 254).toLowerCase();

  await client.query(
    `INSERT INTO school_payment_setup (
       id, bank_name, account_name, account_number, show_to_parents,
       business_name, request_bank, request_account_number, request_account_name,
       finance_contact, contact_email, contact_phone,
       request_status, submitted_at, submitted_by, updated_at
     ) VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'submitted', now(), $12, now())
     ON CONFLICT (id) DO UPDATE SET
       bank_name = EXCLUDED.bank_name,
       account_name = EXCLUDED.account_name,
       account_number = EXCLUDED.account_number,
       show_to_parents = EXCLUDED.show_to_parents,
       business_name = EXCLUDED.business_name,
       request_bank = EXCLUDED.request_bank,
       request_account_number = EXCLUDED.request_account_number,
       request_account_name = EXCLUDED.request_account_name,
       finance_contact = EXCLUDED.finance_contact,
       contact_email = EXCLUDED.contact_email,
       contact_phone = EXCLUDED.contact_phone,
       request_status = 'submitted',
       submitted_at = now(),
       submitted_by = EXCLUDED.submitted_by,
       updated_at = now()`,
    [
      bankName,
      accountName,
      accountNumber,
      showToParents,
      businessName,
      requestBank,
      requestAccountNumber,
      requestAccountName,
      financeContact,
      contactEmail,
      contactPhone,
      accountId,
    ],
  );

  const requestId = newId();
  await controlPool.query(
    `INSERT INTO tenant_payment_setup_requests (
       id, tenant_id, school_name, tenant_slug, submitted_by_email,
       bank_name, account_name, account_number, show_to_parents,
       business_name, request_bank, request_account_number, request_account_name,
       finance_contact, contact_email, contact_phone, status, updated_at
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'submitted', now()
     )
     ON CONFLICT (tenant_id) DO UPDATE SET
       school_name = EXCLUDED.school_name,
       tenant_slug = EXCLUDED.tenant_slug,
       submitted_by_email = EXCLUDED.submitted_by_email,
       bank_name = EXCLUDED.bank_name,
       account_name = EXCLUDED.account_name,
       account_number = EXCLUDED.account_number,
       show_to_parents = EXCLUDED.show_to_parents,
       business_name = EXCLUDED.business_name,
       request_bank = EXCLUDED.request_bank,
       request_account_number = EXCLUDED.request_account_number,
       request_account_name = EXCLUDED.request_account_name,
       finance_contact = EXCLUDED.finance_contact,
       contact_email = EXCLUDED.contact_email,
       contact_phone = EXCLUDED.contact_phone,
       status = 'submitted',
       operator_notes = NULL,
       acted_by = NULL,
       acted_at = NULL,
       updated_at = now()`,
    [
      requestId,
      tenantId,
      schoolName,
      tenantSlug,
      submittedByEmail,
      bankName,
      accountName,
      accountNumber,
      showToParents,
      businessName,
      requestBank,
      requestAccountNumber,
      requestAccountName,
      financeContact,
      contactEmail,
      contactPhone,
    ],
  );

  await audit(
    client,
    accountId,
    'payment_setup.request_submitted',
    `Paystack setup request submitted (${businessName})`,
  );

  await createInAppNotification(client, {
    accountId,
    kind: 'system',
    title: 'Payment setup submitted',
    body: 'Your school bank details and Paystack setup request were sent to the platform provider.',
    href: '/app/payments',
    sourceType: 'school_payment_setup',
    sourceId: PAYMENT_SETUP_ENTITY_ID,
  });

  return getSchoolPaymentSetup(client, accountId);
}

export async function listPlatformPaymentSetupRequests(
  controlPool: Pool,
): Promise<PlatformPaymentSetupRequest[]> {
  const result = await controlPool.query(
    `SELECT * FROM tenant_payment_setup_requests ORDER BY updated_at DESC LIMIT 200`,
  );
  return result.rows.map((row) => mapPlatform(row as Record<string, unknown>));
}

export async function actOnPlatformPaymentSetupRequest(
  controlPool: Pool,
  actorId: string,
  requestId: string,
  input: { status: PlatformPaymentSetupRequest['status']; operatorNotes?: string | null },
): Promise<PlatformPaymentSetupRequest> {
  const id = requireUuid(requestId, 'requestId');
  const actor = requireUuid(actorId, 'actorId');
  const notes =
    input.operatorNotes == null || String(input.operatorNotes).trim() === ''
      ? null
      : String(input.operatorNotes)
          .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 2000);
  const result = await controlPool.query(
    `UPDATE tenant_payment_setup_requests
        SET status = $2,
            operator_notes = $3,
            acted_by = $4,
            acted_at = now(),
            updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [id, input.status, notes, actor],
  );
  if (!result.rowCount) {
    throw new TenantAccessError('PAYMENT_SETUP_NOT_FOUND', 'Payment setup request not found');
  }
  return mapPlatform(result.rows[0] as Record<string, unknown>);
}
