'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, TextField } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';
import {
  PlatformDeskCallout,
  PlatformSection,
  PlatformTableRegion,
} from '../../platform-desk';
import {
  PlatformMetricCard,
  PlatformMetricGrid,
} from '../../platform-layout';

type RollupRow = {
  tenantId: string;
  slug: string;
  displayName: string;
  lifecycleState: string;
  studentsCount: number;
  teachersCount: number;
  guardiansCount: number;
  staffCount: number;
  schoolAccountsActive: number;
  lastRefreshedAt: string | null;
  lastJobStatus: string;
  lastErrorCode: string;
};

type FleetTotals = {
  activeTenants: number;
  tenantsWithRollups: number;
  studentsCount: number;
  teachersCount: number;
  guardiansCount: number;
  staffCount: number;
  schoolAccountsActive: number;
};

function formatWhen(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(iso),
    );
  } catch {
    return iso;
  }
}

export function SchoolUsersFleetPanel() {
  const [rollups, setRollups] = useState<RollupRow[]>([]);
  const [fleet, setFleet] = useState<FleetTotals | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (query?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = query?.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const res = await ccGet<{ rollups: RollupRow[]; fleet: FleetTotals }>(`/users/fleet${qs}`);
      setRollups(res.rollups);
      setFleet(res.fleet);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load fleet counts');
      setRollups([]);
      setFleet(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onRefreshAll() {
    setRefreshing(true);
    setError(null);
    try {
      await ccPost('/tenants/usage/refresh', {});
      await load(q);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refresh failed');
    } finally {
      setRefreshing(false);
    }
  }

  async function onRefreshOne(tenantId: string) {
    setError(null);
    try {
      await ccPost(`/tenants/${tenantId}/usage/refresh`, {});
      await load(q);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'School refresh failed');
    }
  }

  if (loading && !fleet) {
    return <p className="ms-cc-freshness">Loading fleet aggregates…</p>;
  }

  return (
    <div className="ms-school-fleet ms-plat-desk-stack" data-b4="aggregates-only">
      <PlatformDeskCallout>
        Counts come from control-plane rollups (ADR-017 B4). Individual pupil, guardian, or staff
        records are not listed here — use{' '}
        <Link href="/platform/support-grants">OD-13 support grants</Link> when row-level access is
        required.
      </PlatformDeskCallout>

      {error ? (
        <Alert tone="error">
          <strong>Fleet view unavailable</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      {fleet ? (
        <PlatformSection
          title="Network totals"
          description="Summed across schools in this snapshot — not a live feed of named people."
        >
          <PlatformMetricGrid>
            <PlatformMetricCard label="Active schools" value={fleet.activeTenants} />
            <PlatformMetricCard label="With rollups" value={fleet.tenantsWithRollups} />
            <PlatformMetricCard label="School accounts" value={fleet.schoolAccountsActive} />
            <PlatformMetricCard label="Students" value={fleet.studentsCount} note="Active profiles" />
            <PlatformMetricCard label="Teachers" value={fleet.teachersCount} />
            <PlatformMetricCard label="Guardians" value={fleet.guardiansCount} />
            <PlatformMetricCard label="Staff" value={fleet.staffCount} />
          </PlatformMetricGrid>
        </PlatformSection>
      ) : null}

      <PlatformSection
        title="Per-school rollups"
        description={loading ? 'Loading…' : `${rollups.length} school${rollups.length === 1 ? '' : 's'} in this table`}
        actions={
          <div className="ms-plat-fleet-toolbar-actions">
            <Button
              type="button"
              variant="primary"
              disabled={refreshing}
              onClick={() => void onRefreshAll()}
            >
              {refreshing ? 'Refreshing…' : 'Refresh all'}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void load(q)}>
              Reload
            </Button>
          </div>
        }
      >
        <form
          className="ms-plat-fleet-search"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const nextQ = String(fd.get('q') ?? '');
            setQ(nextQ);
            void load(nextQ);
          }}
        >
          <TextField name="q" label="Filter" defaultValue={q} placeholder="Slug or school name" />
          <Button type="submit" variant="secondary">
            Apply filter
          </Button>
        </form>

        {loading ? <p className="ms-ov-quiet">Updating table…</p> : null}

        <PlatformTableRegion caption="Population and account counts per school">
          <table className="ms-plat-table ms-table--compact ms-plat-table--numeric">
            <thead>
              <tr>
                <th scope="col">School</th>
                <th scope="col">Lifecycle</th>
                <th scope="col">Accounts</th>
                <th scope="col">Students</th>
                <th scope="col">Teachers</th>
                <th scope="col">Guardians</th>
                <th scope="col">Staff</th>
                <th scope="col">Job</th>
                <th scope="col">Refreshed</th>
                <th scope="col">
                  <span className="ms-sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rollups.length === 0 ? (
                <tr>
                  <td colSpan={10} className="ms-empty">
                    No schools match this filter.
                  </td>
                </tr>
              ) : (
                rollups.map((row) => (
                  <tr key={row.tenantId}>
                    <td>
                      <strong>{row.displayName}</strong>
                      <span className="ms-plat-table-subline">{row.slug}</span>
                    </td>
                    <td>
                      <span className="ms-sg-status">{row.lifecycleState}</span>
                    </td>
                    <td>{row.schoolAccountsActive}</td>
                    <td>{row.studentsCount}</td>
                    <td>{row.teachersCount}</td>
                    <td>{row.guardiansCount}</td>
                    <td>{row.staffCount}</td>
                    <td>
                      <span className="ms-plat-badge">{row.lastJobStatus}</span>
                      {row.lastErrorCode ? (
                        <span className="ms-plat-table-subline">{row.lastErrorCode}</span>
                      ) : null}
                    </td>
                    <td>{formatWhen(row.lastRefreshedAt)}</td>
                    <td>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => void onRefreshOne(row.tenantId)}
                      >
                        Refresh
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </PlatformTableRegion>
      </PlatformSection>
    </div>
  );
}