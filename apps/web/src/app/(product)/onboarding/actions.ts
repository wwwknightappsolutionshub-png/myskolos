'use server';

import { sanitizeMarketingTextField } from '@myskolos/db/marketing-contact-validation';
import { ProvisionSchoolRequestSchema } from '@myskolos/contracts';

type ProvisionInput = {
  displayName: string;
  slug: string;
  primaryHost: string;
};

export type ProvisionActionResult =
  | {
      ok: true;
      tenantId: string;
      primaryHost: string;
      lifecycleState: string;
    }
  | { ok: false; code: string; message: string };

export async function provisionSchoolAction(
  input: ProvisionInput,
): Promise<ProvisionActionResult> {
  const apiBase =
    process.env.API_INTERNAL_URL?.trim() ||
    process.env.API_PUBLIC_URL?.trim() ||
    'http://127.0.0.1:4000';
  const secret = process.env.TENANT_PROVISIONING_SECRET?.trim();
  if (!secret || secret.length < 32) {
    return {
      ok: false,
      code: 'PROVISIONING_NOT_CONFIGURED',
      message:
        'Server provisioning is not configured. Set TENANT_PROVISIONING_SECRET (≥32 chars) for local evaluation.',
    };
  }

  const displayName = sanitizeMarketingTextField(input.displayName, { min: 2, max: 200 });
  const slug = input.slug.trim().toLowerCase();
  const primaryHost = sanitizeMarketingTextField(input.primaryHost.toLowerCase(), {
    min: 3,
    max: 253,
  });
  if (!displayName || !primaryHost) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      message: 'School name and host must use ASCII letters, numbers and common punctuation only.',
    };
  }

  const parsed = ProvisionSchoolRequestSchema.safeParse({ displayName, slug, primaryHost });
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      message: 'Check school name, slug, and trusted host format.',
    };
  }

  const res = await fetch(`${apiBase.replace(/\/$/, '')}/api/v1/onboarding/schools`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-myskolos-provisioning-key': secret,
    },
    body: JSON.stringify(parsed.data),
    cache: 'no-store',
  });

  const data = (await res.json().catch(() => ({}))) as {
    tenantId?: string;
    primaryHost?: string;
    lifecycleState?: string;
    code?: string;
    message?: string;
  };

  if (!res.ok) {
    return {
      ok: false,
      code: data.code ?? `HTTP_${res.status}`,
      message: data.message ?? 'Provisioning failed',
    };
  }
  if (data.lifecycleState !== 'ACTIVE' || !data.tenantId || !data.primaryHost) {
    return {
      ok: false,
      code: 'NOT_ACTIVE',
      message: `School not activated (state=${data.lifecycleState ?? 'unknown'})`,
    };
  }
  return {
    ok: true,
    tenantId: data.tenantId,
    primaryHost: data.primaryHost,
    lifecycleState: data.lifecycleState,
  };
}