import { z } from 'zod';

export const PLATFORM_GATEWAY_PROVIDERS = ['bachs', 'flutterwave', 'stripe', 'nomba'] as const;
export const PlatformGatewayProviderSchema = z.enum(PLATFORM_GATEWAY_PROVIDERS);

export const PLATFORM_GATEWAY_MODES = ['test', 'live'] as const;
export const PlatformGatewayModeSchema = z.enum(PLATFORM_GATEWAY_MODES);

export const PlatformPaymentGatewayUpsertSchema = z
  .object({
    provider: PlatformGatewayProviderSchema,
    mode: PlatformGatewayModeSchema,
    status: z.enum(['disabled', 'ready', 'test_failed']).optional(),
    publicKey: z.string().max(200).nullable().optional(),
    apiSecret: z.string().max(500).nullable().optional(),
    webhookSecret: z.string().max(500).nullable().optional(),
  })
  .strict();

export const PlatformPaymentGatewaySetDefaultSchema = z
  .object({
    gatewayId: z.string().uuid(),
  })
  .strict();

export const BachsSchoolConnectorSchema = z
  .object({
    bachsDestinationAccountId: z.string().max(80).nullable().optional(),
    acceptOnlinePayments: z.boolean().optional(),
    bachsSplitMode: z.enum(['platform_fee', 'transfer_amount']).nullable().optional(),
    bachsTransferAmountKobo: z.number().int().nonnegative().nullable().optional(),
    bachsPlatformFeeKobo: z.number().int().nonnegative().nullable().optional(),
  })
  .strict();

export const FlutterwaveSchoolConnectorSchema = z
  .object({
    flutterwaveSubaccountId: z.string().max(80).nullable().optional(),
    acceptOnlinePayments: z.boolean().optional(),
    flutterwavePlatformFeeKobo: z.number().int().nonnegative().nullable().optional(),
  })
  .strict();

export const StripeSchoolConnectorSchema = z
  .object({
    stripeConnectedAccountId: z.string().max(80).nullable().optional(),
    acceptOnlinePayments: z.boolean().optional(),
    stripePlatformFeeKobo: z.number().int().nonnegative().nullable().optional(),
  })
  .strict();

export const NombaSchoolConnectorSchema = z
  .object({
    nombaSubaccountId: z.string().max(80).nullable().optional(),
    acceptOnlinePayments: z.boolean().optional(),
    nombaPlatformFeeKobo: z.number().int().nonnegative().nullable().optional(),
  })
  .strict();