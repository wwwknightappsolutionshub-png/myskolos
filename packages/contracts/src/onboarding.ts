import { z } from 'zod';

/** POST /api/v1/onboarding/schools */
export const ProvisionSchoolRequestSchema = z.object({
  displayName: z.string().min(2).max(200),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(64)
    .optional(),
  primaryHost: z.string().min(3).max(253),
});

export type ProvisionSchoolRequest = z.infer<typeof ProvisionSchoolRequestSchema>;

export const ProvisionSchoolResponseSchema = z.object({
  tenantId: z.string().uuid(),
  slug: z.string(),
  primaryHost: z.string(),
  lifecycleState: z.enum([
    'PROVISIONING',
    'MIGRATIONS_APPLIED',
    'ACTIVE',
    'SUSPENDED',
    'FAILED',
    'DECOMMISSIONED',
  ]),
  schemaVersion: z.number().int().nonnegative(),
});

export type ProvisionSchoolResponse = z.infer<typeof ProvisionSchoolResponseSchema>;

/** OpenAPI fragment for onboarding (P0). Activation only after server-side success. */
export const onboardingOpenApiPaths = {
  '/api/v1/onboarding/schools': {
    post: {
      summary: 'Provision a school tenant (synthetic/dev; production gated)',
      description:
        'Creates control-plane row, dedicated database, roles, migrations and health checks. Returns ACTIVE only when all steps succeed. Never accepts client DB connection fields.',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ProvisionSchoolRequest' },
          },
        },
      },
      responses: {
        '201': {
          description: 'School provisioned and ACTIVE',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ProvisionSchoolResponse' },
            },
          },
        },
        '400': { description: 'Invalid input or provisioning failure (fail closed)' },
        '403': {
          description:
            'Provisioning disabled in production, or missing platform operator session / provisioning key',
        },
      },
    },
  },
  '/api/v1/onboarding/schools/{tenantId}': {
    get: {
      summary: 'Get onboarding/lifecycle status (no secret_ref)',
      parameters: [
        {
          name: 'tenantId',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      responses: {
        '200': { description: 'Tenant lifecycle summary' },
        '403': { description: 'Unknown tenant' },
      },
    },
  },
} as const;
