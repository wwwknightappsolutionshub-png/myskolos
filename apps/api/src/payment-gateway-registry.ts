/**
 * API-facing payment gateway registry — delegates to @myskolos/db resolvers.
 * Keeps Paystack-specific HTTP in paystack-dispatch behind the same gate.
 */
import type { Pool, PoolClient } from 'pg';
import {
  assertSchoolOnlineCheckoutAllowed,
  getSchoolPaymentSetupWithGateway,
  resolveSchoolPaymentGateway,
  type ResolvedSchoolPaymentGateway,
  type SchoolPaymentSetupWithGateway,
} from '@myskolos/db';
import { paymentGatewayDisplayName, type PaymentGatewayId } from '@myskolos/contracts';

export const DEFAULT_SCHOOL_ONLINE_PROVIDER: PaymentGatewayId = 'bachs';

export function labelGatewayProvider(id: PaymentGatewayId): string {
  return paymentGatewayDisplayName(id);
}

export async function schoolPaymentSetupForApi(
  controlPool: Pool,
  client: PoolClient,
  accountId: string,
): Promise<SchoolPaymentSetupWithGateway> {
  return getSchoolPaymentSetupWithGateway(controlPool, client, accountId);
}

export async function resolveSchoolGateway(
  controlPool: Pool,
  client: PoolClient,
): Promise<ResolvedSchoolPaymentGateway> {
  return resolveSchoolPaymentGateway(controlPool, client);
}

export async function requireSchoolOnlineCheckout(
  controlPool: Pool,
  client: PoolClient,
): Promise<ResolvedSchoolPaymentGateway> {
  return assertSchoolOnlineCheckoutAllowed(controlPool, client);
}