import { z } from 'zod';

/** Registered school online payment providers (platform default). */
export const PAYMENT_GATEWAY_IDS = [
  'manual',
  'bachs',
  'flutterwave',
  'stripe',
  'nomba',
  'paystack',
] as const;
export const PaymentGatewayIdSchema = z.enum(PAYMENT_GATEWAY_IDS);
export type PaymentGatewayId = z.infer<typeof PaymentGatewayIdSchema>;

/** School card checkout readiness (platform + school opt-in). */
export const SCHOOL_PAYMENT_GATEWAY_STATUSES = [
  'not_configured',
  'test',
  'live',
] as const;
export const SchoolPaymentGatewayStatusSchema = z.enum(SCHOOL_PAYMENT_GATEWAY_STATUSES);
export type SchoolPaymentGatewayStatus = z.infer<typeof SchoolPaymentGatewayStatusSchema>;

/** Additive fields on GET /school/payment-setup (legacy Paystack fields unchanged). */
export const SchoolPaymentSetupGatewayFieldsSchema = z
  .object({
    gatewayProvider: PaymentGatewayIdSchema,
    gatewayStatus: SchoolPaymentGatewayStatusSchema,
    acceptOnlinePayments: z.boolean(),
    onlinePaymentsLabel: z.string().max(200),
    onlinePaymentsOptIn: z.boolean().optional(),
  })
  .strict();

export type SchoolPaymentSetupGatewayFields = z.infer<
  typeof SchoolPaymentSetupGatewayFieldsSchema
>;

export type PaymentGatewayCapabilities = {
  id: PaymentGatewayId;
  displayName: string;
  supportsCardCheckout: boolean;
  supportsWebhookSettlement: boolean;
  phaseACheckoutImplemented: boolean;
};

export const PAYMENT_GATEWAY_CAPABILITIES: Record<
  PaymentGatewayId,
  PaymentGatewayCapabilities
> = {
  manual: {
    id: 'manual',
    displayName: 'Manual / offline',
    supportsCardCheckout: false,
    supportsWebhookSettlement: false,
    phaseACheckoutImplemented: false,
  },
  bachs: {
    id: 'bachs',
    displayName: 'Bachs',
    supportsCardCheckout: true,
    supportsWebhookSettlement: true,
    phaseACheckoutImplemented: true,
  },
  flutterwave: {
    id: 'flutterwave',
    displayName: 'Flutterwave',
    supportsCardCheckout: true,
    supportsWebhookSettlement: true,
    phaseACheckoutImplemented: true,
  },
  stripe: {
    id: 'stripe',
    displayName: 'Stripe',
    supportsCardCheckout: true,
    supportsWebhookSettlement: true,
    phaseACheckoutImplemented: true,
  },
  nomba: {
    id: 'nomba',
    displayName: 'Nomba',
    supportsCardCheckout: true,
    supportsWebhookSettlement: true,
    phaseACheckoutImplemented: true,
  },
  paystack: {
    id: 'paystack',
    displayName: 'Paystack (legacy)',
    supportsCardCheckout: true,
    supportsWebhookSettlement: true,
    phaseACheckoutImplemented: true,
  },
};

export function paymentGatewayDisplayName(id: PaymentGatewayId): string {
  return PAYMENT_GATEWAY_CAPABILITIES[id].displayName;
}