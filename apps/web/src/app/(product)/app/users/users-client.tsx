'use client';

import { useMemo, useState } from 'react';
import { TextField } from '@myskolos/ui';
import { DashBoard } from '@/components/dash/DashLayout';

const ROLE_LABELS: Record<string, string> = {
  school_admin: 'Admin',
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
  const [q, setQ] = useState('');
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');

  const roles = useMemo(() => {
    const set = new Set<string>();
    for (const a of accounts) for (const r of a.roles) set.add(r);
    return [...set].sort();
  }, [accounts]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return accounts.filter((a) => {
      if (role !== 'all' && !a.roles.includes(role)) return false;
      if (status !== 'all' && a.status !== status) return false;
      if (!needle) return true;
      return `${a.displayName} ${a.email} ${a.roles.join(' ')}`.toLowerCase().includes(needle);
    });
  }, [accounts, q, role, status]);

  return (
    <div className="ms-mod">
      <DashBoard title="Directory" subtitle="School-local accounts only">
        <div className="ms-staff-filters">
          <TextField
            id="users-search"
            label="Search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name or email"
          />
          <label className="ms-staff-select" htmlFor="users-role">
            Role
            <select id="users-role" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="all">All roles</option>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r] ?? r}
                </option>
              ))}
            </select>
          </label>
          <label className="ms-staff-select" htmlFor="users-status">
            Status
            <select id="users-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="invited">Invited</option>
              <option value="suspended">Suspended</option>
            </select>
          </label>
        </div>
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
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
                <tr key={a.id}>
                  <td>{a.displayName || '—'}</td>
                  <td>{a.email}</td>
                  <td>{a.roles.map((r) => ROLE_LABELS[r] ?? r).join(', ') || 'none'}</td>
                  <td>
                    <span
                      className={
                        a.status === 'active'
                          ? 'ms-sg-status ms-sg-status-ok'
                          : 'ms-sg-status ms-sg-status-pending'
                      }
                    >
                      {a.status}
                    </span>
                  </td>
                  <td>{a.mfaEnabled ? 'enabled' : 'not enrolled'}</td>
                </tr>
              ))}
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ color: 'var(--ms-muted)' }}>
                    No accounts match these filters.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <p className="ms-staff-count">
          {filtered.length} {filtered.length === 1 ? 'account' : 'accounts'}
        </p>
      </DashBoard>
    </div>
  );
}
