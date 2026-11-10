/**
 * Platform Overview school counts from control-plane tenant registry rows.
 * Authoritative field: tenants.lifecycle_state (see packages/db TenantLifecycle).
 *
 * Plain meaning:
 * - registered = every school row in the registry
 * - active = lifecycle ACTIVE (usable school)
 * - pending = still being provisioned (not yet ACTIVE, not suspended/failed/offboard)
 */

export type TenantLifecycleInput = { lifecycle_state: string };

const PENDING_STATES = new Set([
  'REQUESTED',
  'VALIDATED',
  'DB_CREATED',
  'ROLE_CREATED',
  'MIGRATIONS_APPLIED',
  'BASE_DATA_SEEDED',
  'HEALTH_CHECKED',
  'DOMAIN_READY',
]);

export type PlatformTenantMetrics = {
  registered: number;
  active: number;
  pending: number;
  /** Rows that are neither ACTIVE nor in the pending provisioning set (e.g. SUSPENDED). */
  other: number;
};

export function summarizeTenantLifecycle(
  tenants: readonly TenantLifecycleInput[],
): PlatformTenantMetrics {
  let active = 0;
  let pending = 0;
  let other = 0;
  for (const t of tenants) {
    const state = String(t.lifecycle_state ?? '')
      .trim()
      .toUpperCase();
    if (state === 'ACTIVE') {
      active += 1;
    } else if (PENDING_STATES.has(state)) {
      pending += 1;
    } else {
      other += 1;
    }
  }
  return {
    registered: tenants.length,
    active,
    pending,
    other,
  };
}
