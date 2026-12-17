import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import {
  getSchoolPaymentSetup,
  type SchoolPaymentSetup,
} from './payment-setup.js';
import {
  getDefaultPlatformPaymentGateway,
  type PlatformGatewayProvider,
} from './platform-payment-gateways.js';
import { getPaystackSettingsInternal, type PaystackAdapter } from './paystack.js';

/** School-facing provider id (from platform default). */
export type PaymentGatewayId =
  | 'manual'
  | 'bachs'
  | 'flutterwave'
  | 'stripe'
  | 'nomba'
  | 'paystack';
export type SchoolPaymentGatewayStatus = 'not_configured' | 'test' | 'live';

export type ResolvedSchoolPaymentGateway = {
  gatewayProvider: PaymentGatewayId;
  gatewayStatus: SchoolPaymentGatewayStatus;
  acceptOnlinePayments: boolean;
  onlinePaymentsLabel: string;
};

export type SchoolPaymentSetupWithGateway = SchoolPaymentSetup &
  ResolvedSchoolPaymentGateway & {
    /** School toggle to allow parent card checkout (DB); distinct from resolved acceptOnlinePayments. */
    onlinePaymentsOptIn: boolean;
  };

function onlineLabel(provider: PaymentGatewayId, status: SchoolPaymentGatewayStatus): string {
  if (status === 'not_configured') {
    return 'Coming soon — online card checkout is not configured yet';
  }
  const name =
    provider === 'bachs'
      ? 'Bachs'
      : provider === 'flutterwave'
        ? 'Flutterwave'
        : provider === 'stripe'
          ? 'Stripe'
          : provider === 'nomba'
            ? 'Nomba'
            : provider === 'paystack'
              ? 'Paystack (legacy)'
              : 'Online payments';
  if (status === 'live') return `${name} live checkout enabled`;
  return `${name} test checkout enabled`;
}

export type SchoolGatewayConnector = {
  acceptOnlinePayments: boolean;
  paystackSubaccountCode: string | null;
  acceptPaystack: boolean;
  bachsDestinationAccountId: string | null;
  flutterwaveSubaccountId: string | null;
  stripeConnectedAccountId: string | null;
  nombaSubaccountId: string | null;
};

export async function readSchoolGatewayConnector(
  client: PoolClient,
): Promise<SchoolGatewayConnector> {
  const school = await client.query<{
    accept_paystack: boolean;
    paystack_subaccount_code: string | null;
    accept_online_payments: boolean;
    bachs_destination_account_id: string | null;
    flutterwave_subaccount_id: string | null;
    stripe_connected_account_id: string | null;
    nomba_subaccount_id: string | null;
  }>(
    `SELECT accept_paystack, paystack_subaccount_code, accept_online_payments,
            bachs_destination_account_id, flutterwave_subaccount_id,
            stripe_connected_account_id, nomba_subaccount_id
     FROM school_payment_setup WHERE id = 1`,
  );
  const row = school.rows[0];
  return {
    acceptPaystack: Boolean(row?.accept_paystack),
    paystackSubaccountCode:
      row?.paystack_subaccount_code == null ? null : String(row.paystack_subaccount_code),
    acceptOnlinePayments: Boolean(row?.accept_online_payments),
    bachsDestinationAccountId:
      row?.bachs_destination_account_id == null ? null : String(row.bachs_destination_account_id),
    flutterwaveSubaccountId:
      row?.flutterwave_subaccount_id == null ? null : String(row.flutterwave_subaccount_id),
    stripeConnectedAccountId:
      row?.stripe_connected_account_id == null ? null : String(row.stripe_connected_account_id),
    nombaSubaccountId:
      row?.nomba_subaccount_id == null ? null : String(row.nomba_subaccount_id),
  };
}

/** @internal fact resolver for tests */
export function resolveSchoolPaymentGatewayFromFacts(input: {
  platformProvider: PlatformGatewayProvider | null;
  platformReady: boolean;
  platformMode: 'test' | 'live' | null;
  school: SchoolGatewayConnector;
  paystackLegacy?: { adapter: PaystackAdapter; secretConfigured: boolean };
}): ResolvedSchoolPaymentGateway {
  let gatewayProvider: PaymentGatewayId = 'manual';
  let gatewayStatus: SchoolPaymentGatewayStatus = 'not_configured';

  const legacyPaystackReady =
    input.paystackLegacy?.adapter !== 'none' && Boolean(input.paystackLegacy?.secretConfigured);
  const provider = input.platformProvider;
  let platformReady = input.platformReady;
  if (provider && input.platformReady) {
    gatewayProvider = provider;
    gatewayStatus = input.platformMode === 'live' ? 'live' : 'test';
  } else if (legacyPaystackReady && provider == null) {
    gatewayProvider = 'paystack';
    platformReady = true;
    gatewayStatus = input.paystackLegacy!.adapter === 'live' ? 'live' : 'test';
  }

  let schoolReady = false;
  if (gatewayProvider === 'bachs') {
    schoolReady =
      input.school.acceptOnlinePayments &&
      Boolean(input.school.bachsDestinationAccountId?.trim());
  } else if (gatewayProvider === 'paystack') {
    schoolReady =
      input.school.acceptPaystack &&
      Boolean(input.school.paystackSubaccountCode?.trim()) &&
      Boolean(input.paystackLegacy?.secretConfigured);
  } else if (gatewayProvider === 'flutterwave') {
    schoolReady =
      input.school.acceptOnlinePayments &&
      Boolean(input.school.flutterwaveSubaccountId?.trim());
  } else if (gatewayProvider === 'stripe') {
    schoolReady =
      input.school.acceptOnlinePayments &&
      Boolean(input.school.stripeConnectedAccountId?.trim());
  } else if (gatewayProvider === 'nomba') {
    schoolReady =
      input.school.acceptOnlinePayments && Boolean(input.school.nombaSubaccountId?.trim());
  }

  if (!schoolReady || !platformReady) {
    gatewayStatus = 'not_configured';
  }

  const acceptOnlinePayments = gatewayStatus !== 'not_configured';
  return {
    gatewayProvider,
    gatewayStatus,
    acceptOnlinePayments,
    onlinePaymentsLabel: onlineLabel(gatewayProvider, gatewayStatus),
  };
}

export async function resolveSchoolPaymentGateway(
  controlPool: Pool,
  client: PoolClient,
): Promise<ResolvedSchoolPaymentGateway> {
  const def = await getDefaultPlatformPaymentGateway(controlPool);
  const paystack = await getPaystackSettingsInternal(controlPool);
  const school = await readSchoolGatewayConnector(client);
  const platformReady = Boolean(def && def.status === 'ready' && def.apiSecret);
  return resolveSchoolPaymentGatewayFromFacts({
    platformProvider: def?.provider ?? null,
    platformReady,
    platformMode: def?.mode ?? null,
    school,
    paystackLegacy: {
      adapter: paystack.adapter,
      secretConfigured: paystack.secretRefConfigured,
    },
  });
}

export async function getSchoolPaymentSetupWithGateway(
  controlPool: Pool,
  client: PoolClient,
  accountId: string,
): Promise<SchoolPaymentSetupWithGateway> {
  const setup = await getSchoolPaymentSetup(client, accountId);
  const gateway = await resolveSchoolPaymentGateway(controlPool, client);
  const onlinePaymentsOptIn = setup.acceptOnlinePayments;
  return { ...setup, ...gateway, onlinePaymentsOptIn };
}

export async function assertSchoolOnlineCheckoutAllowed(
  controlPool: Pool,
  client: PoolClient,
): Promise<ResolvedSchoolPaymentGateway> {
  const gateway = await resolveSchoolPaymentGateway(controlPool, client);
  if (!gateway.acceptOnlinePayments) {
    throw new TenantAccessError(
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Online card checkout is not configured for this school. Manual recording (cash, transfer, POS) still works.',
    );
  }
  return gateway;
}

export async function schoolPaystackUiConnected(
  controlPool: Pool,
  client: PoolClient,
): Promise<boolean> {
  const gateway = await resolveSchoolPaymentGateway(controlPool, client);
  return gateway.acceptOnlinePayments;
}