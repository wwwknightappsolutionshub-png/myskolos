import { Suspense } from 'react';
import Link from 'next/link';
import {
  platformApiBase,
  platformCookieHeader,
} from '@/lib/platform-session';
import { summarizeTenantLifecycle } from '@/lib/platform-tenant-metrics';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { PlatformDeskCallout, PlatformDeskDisclosure } from '../platform-desk';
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
  const group = getPlatformMenuGroup('schools')!;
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

  return (
    <PlatformModuleShell
      group={group}
      kicker="School network"
      title="Schools"
      purpose="Control-plane directory with B4 population rollups (counts only), lifecycle controls, and gated provider actions."
      actions={[
        { href: '/platform/support-grants', label: 'Support grants' },
        { href: '/platform/users/fleet', label: 'Fleet counts' },
        { href: '/platform', label: 'Overview', primary: true },
      ]}
      stats={
        metrics
          ? [
              { label: 'Registered', value: String(metrics.registered), note: 'All states' },
              { label: 'Active', value: String(metrics.active), note: 'Lifecycle ACTIVE' },
              { label: 'Pending', value: String(metrics.pending), note: 'Not yet ACTIVE' },
              { label: 'Other', value: String(metrics.other), note: 'Suspended / offboard' },
            ]
          : undefined
      }
      showRelated={false}
    >
      <PlatformDeskCallout>
        Counts come from control-plane rollups (ADR-017 B4). Individual pupil, guardian, or staff
        records are not listed here — use OD-13 support grants when row-level access is required.{' '}
        <Link href="/platform/support-grants">Open grants</Link>
      </PlatformDeskCallout>

      {fleetAccounts != null ? (
        <PlatformDeskDisclosure
          summary={
            <>
              Fleet rollups (B4)
              <span className="ms-plat-disclosure-meta">
                {fleetAccounts} accounts · {fleetStudents ?? '—'} student profiles
              </span>
            </>
          }
        >
          <p className="ms-plat-infra-detail">
            Aggregated across the network — not a live feed of named records.{' '}
            <Link href="/platform/users/fleet">Open fleet view</Link>
          </p>
        </PlatformDeskDisclosure>
      ) : null}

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
    </PlatformModuleShell>
  );
}