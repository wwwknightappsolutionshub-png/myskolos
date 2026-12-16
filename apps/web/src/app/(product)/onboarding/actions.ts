'use server';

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

  const res = await fetch(`${apiBase.replace(/\/$/, '')}/api/v1/onboarding/schools`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-myskolos-provisioning-key': secret,
    },
    body: JSON.stringify({
      displayName: input.displayName.trim(),
      slug: input.slug.trim(),
      primaryHost: input.primaryHost.trim().toLowerCase(),
    }),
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