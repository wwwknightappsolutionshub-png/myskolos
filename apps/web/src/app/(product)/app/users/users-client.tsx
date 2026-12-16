'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

const ROLE_LABELS: Record<string, string> = {
  school_admin: 'School lead',
  teacher: 'Teacher',
  bursar: 'Bursar',
  accounts: 'Accounts',
  parent: 'Parent',
  student: 'Student',
  health_officer: 'Health officer',
  librarian: 'Librarian',
  house_master: 'House master',
  storekeeper: 'Storekeeper',
};

type Account = {
  id: string;
  email: string;
  displayName: string;
  status: string;
  mfaEnabled: boolean;
  roles: string[];
  createdAt: string;
};

export function UsersClient({ accounts }: { accounts: Account[] }) {
  const uid = useId();
  const [tab, setTab] = useState<'directory' | 'roles'>('directory');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rolesHelp, setRolesHelp] = useState<Array<{ id: string; description: string }>>([]);
  const [events, setEvents] = useState<
    Array<{ id: string; occurredAt: string; action: string; summary: string; clientIp: string | null }>
  >([]);

  const roles = useMemo(() => {
    const set = new Set<string>();
    for (const a of accounts) for (const r of a.roles) set.add(r);
    return [...set].sort();
  }, [accounts]);

  const roleCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of accounts) {
      for (const r of a.roles) map.set(r, (map.get(r) ?? 0) + 1);
    }
    return map;
  }, [accounts]);

  const mfaOn = useMemo(() => accounts.filter((a) => a.mfaEnabled).length, [accounts]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return accounts.filter((a) => {
      if (role !== 'all' && !a.roles.includes(role)) return false;
      if (status !== 'all' && a.status !== status) return false;
      if (!needle) return true;
      return `${a.displayName} ${a.email} ${a.roles.join(' ')}`.toLowerCase().includes(needle);
    });
  }, [accounts, q, role, status]);

  const selected = useMemo(
    () => (selectedId ? accounts.find((a) => a.id === selectedId) ?? null : null),
    [accounts, selectedId],
  );

  useEffect(() => {
    void (async () => {
      const res = await browserApi('/school/control-centre/roles', { method: 'GET', csrf: false });
      if (!res.ok) return;
      const body = (await res.json()) as { roles?: Array<{ id: string; description: string }> };
      setRolesHelp(body.roles ?? []);
    })();
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setEvents([]);
      return;
    }
    void (async () => {
      const res = await browserApi(
        `/school/control-centre/audit-events?actorAccountId=${encodeURIComponent(selectedId)}`,
        { method: 'GET', csrf: false },
      );
      if (!res.ok) return;
      const body = (await res.json()) as { events?: typeof events };
      setEvents(body.events ?? []);
    })();
  }, [selectedId]);

  return (
    <div className="ms-users-workspace">
      <div className="ms-users-tabs" role="tablist" aria-label="School users sections">
        <button
          type="button"
          role="tab"
          id={`${uid}-tab-dir`}
          className="ms-users-tab"
          aria-selected={tab === 'directory'}
          aria-controls={`${uid}-panel-dir`}
          onClick={() => setTab('directory')}
        >
          Directory
        </button>
        <button
          type="button"
          role="tab"
          id={`${uid}-tab-roles`}
          className="ms-users-tab"
          aria-selected={tab === 'roles'}
          aria-controls={`${uid}-panel-roles`}
          onClick={() => setTab('roles')}
        >
          Role guide
        </button>
      </div>

      <div
        role="tabpanel"
        id={`${uid}-panel-dir`}
        className="ms-users-tabpanel"
        aria-labelledby={`${uid}-tab-dir`}
        hidden={tab !== 'directory'}
      >
        {tab === 'directory' ? (
          <section className="ms-users-panel" aria-labelledby={`${uid}-dir-title`}>
            <header className="ms-users-panel-head">
              <div>
                <p className="ms-users-kicker">School accounts</p>
                <h2 id={`${uid}-dir-title`}>Account directory</h2>
              </div>
              <p className="ms-users-panel-count" aria-live="polite">
                {filtered.length} shown · {accounts.length} total
              </p>
            </header>

            <p className="ms-users-lede">
              People who can sign in to this school only. Platform owner accounts use{' '}
              <code className="ms-users-code">/platform</code> and are not listed here.
            </p>

            <div className="ms-users-kpis" aria-label="Account counts">
              <div className="ms-users-kpi">
                <strong>{accounts.length}</strong>
                <span>Total</span>
              </div>
              <div className="ms-users-kpi">
                <strong>{roleCounts.get('teacher') ?? 0}</strong>
                <span>Teachers</span>
              </div>
              <div className="ms-users-kpi">
                <strong>{roleCounts.get('student') ?? 0}</strong>
                <span>Students</span>
              </div>
              <div className="ms-users-kpi">
                <strong>{roleCounts.get('school_admin') ?? 0}</strong>
                <span>School leads</span>
              </div>
              <div className="ms-users-kpi">
                <strong>{mfaOn}</strong>
                <span>MFA on</span>
              </div>
            </div>

            <div className="ms-users-tools">
              <TextField
                id={`${uid}-search`}
                label="Search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Name or email"
              />
              <label className="ms-field ms-users-filter" htmlFor={`${uid}-role`}>
                <span className="ms-label">Role</span>
                <SelectMenu
                  id={`${uid}-role`}
                  className="ms-input"
                  value={role}
                  onChange={setRole}
                  options={[
                    { value: 'all', label: 'All roles' },
                    ...roles.map((r) => ({ value: String(r), label: ROLE_LABELS[r] ?? r })),
                  ]}
                />
              </label>
              <label className="ms-field ms-users-filter" htmlFor={`${uid}-status`}>
                <span className="ms-label">Status</span>
                <SelectMenu
                  id={`${uid}-status`}
                  className="ms-input"
                  value={status}
                  onChange={setStatus}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'active', label: 'Active' },
                    { value: 'invited', label: 'Invited' },
                    { value: 'suspended', label: 'Suspended' },
                  ]}
                />
              </label>
            </div>

            <div className="ms-users-table-wrap">
              <table className="ms-users-table">
                <thead>
                  <tr>
                    <th scope="col">Display name</th>
                    <th scope="col">Email</th>
                    <th scope="col">Roles</th>
                    <th scope="col">Status</th>
                    <th scope="col">MFA</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((a) => (
                    <tr
                      key={a.id}
                      className={selectedId === a.id ? 'is-selected' : ''}
                      onClick={() => setSelectedId(a.id)}
                    >
                      <td>{a.displayName || '—'}</td>
                      <td>{a.email}</td>
                      <td>
                        {a.roles.length === 0
                          ? 'none'
                          : a.roles.map((r) => (
                              <span
                                key={r}
                                className={`ms-users-role-chip${r === 'school_admin' ? ' is-admin' : ''}`}
                              >
                                {ROLE_LABELS[r] ?? r}
                              </span>
                            ))}
                      </td>
                      <td>
                        <span
                          className={
                            a.status === 'active'
                              ? 'ms-users-pill ms-users-pill--ok'
                              : 'ms-users-pill ms-users-pill--pending'
                          }
                        >
                          {a.status}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`ms-users-pill${a.mfaEnabled ? ' ms-users-pill--mfa' : ''}`}
                          data-on={a.mfaEnabled ? 'true' : 'false'}
                        >
                          {a.mfaEnabled ? 'On' : 'Off'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="ms-users-empty-cell">
                        No accounts match these filters.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <section
              className="ms-users-activity"
              aria-labelledby={`${uid}-activity`}
              data-open={selected ? 'true' : 'false'}
            >
              <header className="ms-users-activity-head">
                <h3 id={`${uid}-activity`}>
                  {selected ? `Activity · ${selected.displayName || selected.email}` : 'Recent activity'}
                </h3>
                {selected ? (
                  <button type="button" className="ms-users-link" onClick={() => setSelectedId(null)}>
                    Clear selection
                  </button>
                ) : null}
              </header>
              {!selected ? (
                <p className="ms-users-activity-hint">Select a row in the directory to load audit events.</p>
              ) : events.length === 0 ? (
                <p className="ms-users-activity-hint">No events recorded for this account yet.</p>
              ) : (
                <ul className="ms-users-event-list">
                  {events.map((ev) => (
                    <li key={ev.id}>
                      <time dateTime={ev.occurredAt}>{ev.occurredAt.slice(0, 16)}</time>
                      <span className="ms-users-event-action">{ev.action}</span>
                      <span>{ev.summary}</span>
                      {ev.clientIp ? <span className="ms-users-event-ip">{ev.clientIp}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </section>
        ) : null}
      </div>

      <div
        role="tabpanel"
        id={`${uid}-panel-roles`}
        className="ms-users-tabpanel"
        aria-labelledby={`${uid}-tab-roles`}
        hidden={tab !== 'roles'}
      >
        {tab === 'roles' ? (
          <section className="ms-users-panel" aria-labelledby={`${uid}-roles-title`}>
            <header className="ms-users-panel-head">
              <div>
                <p className="ms-users-kicker">Permissions</p>
                <h2 id={`${uid}-roles-title`}>What each role is</h2>
              </div>
            </header>
            <p className="ms-users-lede">
              Short descriptions from this school&apos;s role catalogue. Assign roles when inviting staff or
              provisioning portal logins.
            </p>
            {rolesHelp.length === 0 ? (
              <p className="ms-users-activity-hint">Role descriptions are loading or unavailable.</p>
            ) : (
              <ul className="ms-users-role-grid">
                {rolesHelp.map((r) => (
                  <li key={r.id} className="ms-users-role-card">
                    <h3>{ROLE_LABELS[r.id] ?? r.id}</h3>
                    <p>{r.description}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}