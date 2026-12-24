import { Suspense } from 'react';
import Link from 'next/link';
import {
  platformApiBase,
  platformCookieHeader,
} from '@/lib/platform-session';
import { summarizeTenantLifecycle } from '@/lib/platform-tenant-metrics';
import { SchoolsWorkspace, type SchoolRow } from './schools-workspace';

export const dynamic = 'force-dynamic';

type RegistryPayload = {
  schools?: Array<{
    id: string;
    slug: string;
    displayName: string;
    lifecycleState: string;
    primaryHost: string;
    createdAt: string;
    usage: SchoolRow['usage'];
  }>;
  fleet?: {
    schoolAccountsActive: number;
    studentsCount: number;
  };
};

function mapRegistryRow(row: NonNullable<RegistryPayload['schools']>[number]): SchoolRow {
  return {
    id: row.id,
    slug: row.slug,
    display_name: row.displayName,
    lifecycle_state: row.lifecycleState,
    primary_host: row.primaryHost,
    created_at: row.createdAt,
    usage: row.usage,
  };
}

/**
 * Schools & tenants — enterprise registry workspace.
 * Control-plane metadata only (no pupil/fee records).
 */
export default async function PlatformSchoolsPage() {
  const cookie = await platformCookieHeader();
  const base = platformApiBase();
  let tenants: SchoolRow[] | null = null;
  let fleetAccounts: number | null = null;
  let fleetStudents: number | null = null;
  let loadError = false;

  if (!cookie) {
    loadError = true;
  } else {
    const res = await fetch(`${base}/api/v1/platform/cc/schools/registry`, {
      headers: { cookie },
      cache: 'no-store',
    });
    if (!res.ok) {
      loadError = true;
    } else {
      const body = (await res.json()) as RegistryPayload;
      tenants = (body.schools ?? []).map(mapRegistryRow);
      if (body.fleet) {
        fleetAccounts = body.fleet.schoolAccountsActive;
        fleetStudents = body.fleet.studentsCount;
      }
    }
  }

  const metrics = tenants ? summarizeTenantLifecycle(tenants) : null;
  const loadedAt = new Date().toISOString();

  return (
    <div className="ms-ov ms-cc-page ms-schools">
      <header className="ms-cc-page-head">
        <div className="ms-cc-page-head-copy">
          <p className="ms-cc-kicker">School network</p>
          <h1 className="ms-display">Schools</h1>
          <p>
            Control-plane directory with B4 population rollups (counts only), lifecycle controls, and
            gated provider actions. Pupil names, fees, and row-level records stay behind OD-13 grants.
          </p>
          <p className="ms-cc-freshness">
            Snapshot loaded <time dateTime={loadedAt}>{loadedAt}</time> · Local Target A (synthetic)
          </p>
        </div>
        <div className="ms-cc-page-actions">
          <a className="ms-cc-page-btn" href="/platform/support-grants">
            Support grants
          </a>
          <a className="ms-cc-page-btn ms-cc-page-btn--primary" href="/platform">
            Overview
          </a>
        </div>
      </header>

      {fleetAccounts != null ? (
        <p className="ms-desk-note">
          Fleet rollups (B4):{' '}
          <strong>{fleetAccounts}</strong> active school accounts across the network ·{' '}
          <strong>{fleetStudents ?? '—'}</strong> active student profiles (aggregated).{' '}
          <Link href="/platform/users/fleet">Open fleet view</Link>
        </p>
      ) : null}

      <section className="ms-cc-pulse" aria-label="Registry snapshot" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <div className="ms-cc-pulse-item">
          <span className="ms-cc-pulse-label">Registered</span>
          <strong className="ms-cc-pulse-value">
            {metrics ? metrics.registered : '—'}
          </strong>
          <span className="ms-cc-pulse-note">{loadError ? 'Unavailable' : 'All states'}</span>
        </div>
        <div className="ms-cc-pulse-item" data-tone={metrics && metrics.pending > 0 ? 'warn' : undefined}>
          <span className="ms-cc-pulse-label">Pending</span>
          <strong className="ms-cc-pulse-value">{metrics ? metrics.pending : '—'}</strong>
          <span className="ms-cc-pulse-note">Not yet ACTIVE</span>
        </div>
        <div className="ms-cc-pulse-item">
          <span className="ms-cc-pulse-label">Active</span>
          <strong className="ms-cc-pulse-value">{metrics ? metrics.active : '—'}</strong>
          <span className="ms-cc-pulse-note">Lifecycle ACTIVE</span>
        </div>
        <div className="ms-cc-pulse-item">
          <span className="ms-cc-pulse-label">Other</span>
          <strong className="ms-cc-pulse-value">{metrics ? metrics.other : '—'}</strong>
          <span className="ms-cc-pulse-note">Suspended / failed / offboard</span>
        </div>
      </section>

      {loadError ? (
        <p className="ms-empty" role="alert">
          Unable to load the school registry.
        </p>
      ) : (
        <Suspense fallback={<p className="ms-ov-quiet">Loading registry workspace…</p>}>
          <SchoolsWorkspace
            tenants={tenants ?? []}
            trustedHostSuffix={process.env.TRUSTED_HOST_SUFFIX ?? '.localhost'}
          />
        </Suspense>
      )}
    </div>
  );
}
