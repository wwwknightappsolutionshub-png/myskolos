import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { accountHasRole, listAccountRoles } from './school-setup.js';

type FeeInternalBypass =
  | 'guardian_pin_checkout'
  | 'paystack_webhook'
  | 'bachs_webhook'
  | 'flutterwave_webhook'
  | 'stripe_webhook'
  | 'nomba_webhook';

/** Roles that may create fee schedules and issue invoices (PRODUCT-SPEC §5 — bursar only). */
export const FEE_INVOICE_CREATOR_ROLES = ['bursar'] as const;

/** Roles the school may toggle for manual payment recording (settings matrix). */
export const FEE_PAYMENT_RECORD_ROLE_OPTIONS = ['bursar', 'accounts', 'school_admin'] as const;

export const DEFAULT_FEE_PAYMENT_RECORD_ROLES: readonly string[] = ['bursar', 'accounts'];

export function normalizeFeePaymentRecordRoles(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_FEE_PAYMENT_RECORD_ROLES];
  const allowed = new Set<string>(FEE_PAYMENT_RECORD_ROLE_OPTIONS);
  const out: string[] = [];
  for (const entry of raw) {
    const id = String(entry).trim();
    if (!allowed.has(id)) continue;
    if (!out.includes(id)) out.push(id);
  }
  if (out.length < 1) {
    throw new TenantAccessError('FEE_SOD_INVALID', 'at least one payment-recording role is required');
  }
  return out;
}

export async function getFeePaymentRecordRoles(client: PoolClient): Promise<string[]> {
  await client.query(`INSERT INTO school_control_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  const row = await client.query(
    `SELECT fee_payment_record_roles FROM school_control_settings WHERE id = 1`,
  );
  return normalizeFeePaymentRecordRoles(row.rows[0]?.fee_payment_record_roles);
}

export async function saveFeePaymentRecordRoles(
  client: PoolClient,
  accountId: string,
  roles: unknown,
): Promise<string[]> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
  const normalized = normalizeFeePaymentRecordRoles(roles);
  await client.query(
    `UPDATE school_control_settings
     SET fee_payment_record_roles = $1::jsonb, updated_at = now(), updated_by = $2
     WHERE id = 1`,
    [JSON.stringify(normalized), accountId],
  );
  return normalized;
}

export async function requireFeeInvoiceCreator(
  client: PoolClient,
  accountId: string,
  bypass: FeeInternalBypass | false = false,
): Promise<void> {
  if (bypass) return;
  for (const roleId of FEE_INVOICE_CREATOR_ROLES) {
    if (await accountHasRole(client, accountId, roleId)) return;
  }
  throw new TenantAccessError(
    'FEE_FINANCE_REQUIRED',
    'Creating fee schedules and invoices requires bursar',
  );
}

export async function requireFeePaymentRecorder(
  client: PoolClient,
  accountId: string,
  bypass: FeeInternalBypass | false = false,
): Promise<void> {
  if (bypass) return;
  const allowed = await getFeePaymentRecordRoles(client);
  const roles = await listAccountRoles(client, accountId);
  for (const roleId of roles) {
    if (allowed.includes(roleId)) return;
  }
  throw new TenantAccessError(
    'FEE_PAYMENT_RECORD_DENIED',
    'Recording fee payments is not allowed for your role under school settings',
  );
}

export async function requireSchoolAdminFeeVoid(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError(
      'FEE_VOID_ADMIN_REQUIRED',
      'school_admin required to void or delete fee invoices',
    );
  }
}

/** Finance staff and school admins may browse fees; teachers use per-student scope elsewhere. */
export async function requireFeeStaffBrowse(client: PoolClient, accountId: string): Promise<void> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const bursar = await accountHasRole(client, accountId, 'bursar');
  const accounts = await accountHasRole(client, accountId, 'accounts');
  if (!admin && !bursar && !accounts) {
    throw new TenantAccessError(
      'FEE_ADMIN_REQUIRED',
      'Fee and payment operations require school_admin, bursar, or accounts',
    );
  }
}