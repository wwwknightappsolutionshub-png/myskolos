'use client';
import { PlatformTableRegion } from '../../platform-desk';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';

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
    <div className="ms-school-fleet" data-b4="aggregates-only">
      <p className="ms-desk-note">
        Counts come from control-plane rollups (ADR-017 B4). Individual pupil, guardian, or staff
        records are not listed here — use OD-13 support grants when row-level access is required.
      </p>

      {error ? (
        <Alert tone="error">
          <strong>Fleet view unavailable</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      {fleet ? (
        <section className="ms-an-kpis" aria-label="Fleet totals">
          <article className="ms-an-kpi">
            <span className="ms-an-kpi-label">Active schools</span>
            <strong className="ms-an-kpi-value">{fleet.activeTenants}</strong>
          </article>
          <article className="ms-an-kpi">
            <span className="ms-an-kpi-label">Schools with rollups</span>
            <strong className="ms-an-kpi-value">{fleet.tenantsWithRollups}</strong>
          </article>
          <article className="ms-an-kpi">
            <span className="ms-an-kpi-label">Active school accounts</span>
            <strong className="ms-an-kpi-value">{fleet.schoolAccountsActive}</strong>
          </article>
          <article className="ms-an-kpi">
            <span className="ms-an-kpi-label">Students (active profiles)</span>
            <strong className="ms-an-kpi-value">{fleet.studentsCount}</strong>
          </article>
          <article className="ms-an-kpi">
            <span className="ms-an-kpi-label">Teachers</span>
            <strong className="ms-an-kpi-value">{fleet.teachersCount}</strong>
          </article>
          <article className="ms-an-kpi">
            <span className="ms-an-kpi-label">Guardians</span>
            <strong className="ms-an-kpi-value">{fleet.guardiansCount}</strong>
          </article>
          <article className="ms-an-kpi">
            <span className="ms-an-kpi-label">Staff</span>
            <strong className="ms-an-kpi-value">{fleet.staffCount}</strong>
          </article>
        </section>
      ) : null}

      <div className="ms-cc-page-actions flex flex-wrap gap-2 items-end" style={{ marginTop: '1rem' }}>
        <form
          className="flex flex-wrap gap-2 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const nextQ = String(fd.get('q') ?? '');
            setQ(nextQ);
            void load(nextQ);
          }}
        >
          <TextField name="q" label="Search schools" defaultValue={q} placeholder="slug or name" />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        <Button type="button" variant="primary" disabled={refreshing} onClick={() => void onRefreshAll()}>
          {refreshing ? 'Refreshing…' : 'Refresh all rollups'}
        </Button>
        <Button type="button" variant="secondary" onClick={() => void load(q)}>
          Reload table
        </Button>
      </div>

      <PlatformTableRegion>
        <table className="ms-plat-table">
          <thead>
            <tr>
              <th scope="col">School</th>
              <th scope="col">Lifecycle</th>
              <th scope="col">Accounts</th>
              <th scope="col">Students</th>
              <th scope="col">Teachers</th>
              <th scope="col">Guardians</th>
              <th scope="col">Staff</th>
              <th scope="col">Rollup</th>
              <th scope="col">Refreshed</th>
              <th scope="col">
                <span className="ms-sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rollups.length === 0 ? (
              <tr>
                <td colSpan={10}>No schools match this search.</td>
              </tr>
            ) : (
              rollups.map((row) => (
                <tr key={row.tenantId}>
                  <td>
                    <strong>{row.displayName}</strong>
                    <span className="ms-field-hint" style={{ display: 'block' }}>
                      {row.slug}
                    </span>
                  </td>
                  <td>{row.lifecycleState}</td>
                  <td>{row.schoolAccountsActive}</td>
                  <td>{row.studentsCount}</td>
                  <td>{row.teachersCount}</td>
                  <td>{row.guardiansCount}</td>
                  <td>{row.staffCount}</td>
                  <td>
                    {row.lastJobStatus}
                    {row.lastErrorCode ? ` (${row.lastErrorCode})` : ''}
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
</div>
  );
}