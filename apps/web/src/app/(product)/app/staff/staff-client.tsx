'use client';

import { FormEvent, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashBoard } from '@/components/dash/DashLayout';

type Staff = {
  id: string;
  staffNumber: string;
  givenName: string;
  familyName: string;
  employmentStatus: string;
  jobTitle: string | null;
  department: string | null;
  accountEmail: string | null;
};

type Teacher = {
  id: string;
  email: string;
  displayName: string;
  staffProfileId: string | null;
};

type Member = {
  key: string;
  accountId: string | null;
  staffProfileId: string | null;
  staffNumber: string | null;
  name: string;
  email: string | null;
  roleId: string;
  roleLabel: string;
  status: 'invited' | 'active' | 'inactive' | 'suspended' | 'hr_only';
};

type InviteRole = { id: string; label: string };

type CreatedInvite = {
  email: string;
  acceptPath: string;
  acceptToken: string;
  expiresAt: string;
};

type View = 'list' | 'invite' | 'created' | 'hr';

const STATUS_LABEL: Record<Member['status'], string> = {
  invited: 'Invited',
  active: 'Active',
  inactive: 'Inactive',
  suspended: 'Suspended',
  hr_only: 'HR only',
};

const FALLBACK_ROLES: InviteRole[] = [
  { id: 'teacher', label: 'Teacher' },
  { id: 'school_admin', label: 'Admin' },
  { id: 'bursar', label: 'Bursar' },
  { id: 'health_officer', label: 'Health officer' },
  { id: 'librarian', label: 'Librarian' },
  { id: 'house_master', label: 'House master' },
  { id: 'storekeeper', label: 'Storekeeper' },
];

export function StaffClient({
  staff: initialStaff,
  teacherAccounts,
  members: initialMembers,
  inviteRoles,
}: {
  staff: Staff[];
  teacherAccounts: Teacher[];
  members: Member[];
  inviteRoles: InviteRole[];
}) {
  const [view, setView] = useState<View>('list');
  const [staff, setStaff] = useState(initialStaff);
  const [members, setMembers] = useState(initialMembers);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const [copied, setCopied] = useState(false);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState('teacher');
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [salary, setSalary] = useState('');

  const [hrGiven, setHrGiven] = useState('');
  const [hrFamily, setHrFamily] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [startedOn, setStartedOn] = useState('');
  const [accountId, setAccountId] = useState('');

  const roles = inviteRoles.length > 0 ? inviteRoles : FALLBACK_ROLES;
  const unlinkedTeachers = useMemo(
    () => teacherAccounts.filter((t) => !t.staffProfileId),
    [teacherAccounts],
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== 'all' && m.roleId !== roleFilter) return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!needle) return true;
      const hay = `${m.name} ${m.email ?? ''} ${m.staffNumber ?? ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [members, q, roleFilter, statusFilter]);

  async function refresh() {
    const res = await browserApi('/staff', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { staff: Staff[]; members: Member[] };
    setStaff(data.staff);
    setMembers(data.members ?? []);
  }

  function resetAlerts() {
    setError(null);
    setMessage(null);
  }

  async function onInvite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    resetAlerts();
    const body: Record<string, unknown> = { email: email.trim(), role };
    if (givenName.trim()) body.givenName = givenName.trim();
    if (familyName.trim()) body.familyName = familyName.trim();
    if (salary.trim()) body.monthlySalaryNaira = Number(salary.trim());
    const res = await browserApi('/staff/invitations', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as {
      code?: string;
      message?: string;
      invitation?: CreatedInvite & { email: string };
    };
    setBusy(false);
    if (!res.ok || !data.invitation) {
      setError(data.message ?? data.code ?? 'Unable to send invitation');
      return;
    }
    setCreated({
      email: data.invitation.email,
      acceptPath: data.invitation.acceptPath,
      acceptToken: data.invitation.acceptToken,
      expiresAt: data.invitation.expiresAt,
    });
    setCopied(false);
    setEmail('');
    setGivenName('');
    setFamilyName('');
    setSalary('');
    setRole('teacher');
    setView('created');
    await refresh();
  }

  async function onCreateHr(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    resetAlerts();
    const body: Record<string, unknown> = { givenName: hrGiven, familyName: hrFamily };
    if (jobTitle.trim()) body.jobTitle = jobTitle.trim();
    if (department.trim()) body.department = department.trim();
    if (startedOn) body.startedOn = startedOn;
    if (accountId) body.accountId = accountId;
    const res = await browserApi('/staff', { method: 'POST', body: JSON.stringify(body) });
    const data = (await res.json()) as { code?: string; message?: string; staff?: Staff };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Unable to create staff profile');
      return;
    }
    setMessage(`HR profile ${data.staff?.staffNumber} saved. Link a login later from their profile.`);
    setHrGiven('');
    setHrFamily('');
    setJobTitle('');
    setDepartment('');
    setStartedOn('');
    setAccountId('');
    setView('list');
    await refresh();
  }

  async function copyLink() {
    if (!created) return;
    const url = `${window.location.origin}${created.acceptPath}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError('Copy failed — select the link and copy it yourself.');
    }
  }

  function exportCsv() {
    const header = ['Name', 'Email', 'Role', 'Profile', 'Status'];
    const rows = filtered.map((m) => [
      m.name,
      m.email ?? '',
      m.roleLabel,
      m.staffNumber ?? '',
      STATUS_LABEL[m.status],
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'staff-directory.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const acceptUrl =
    typeof window !== 'undefined' && created
      ? `${window.location.origin}${created.acceptPath}`
      : created
        ? created.acceptPath
        : '';

  return (
    <div className="ms-mod ms-staff" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      {view === 'list' ? (
        <>
          <div className="ms-staff-toolbar">
            <div className="ms-staff-toolbar-left">
              <button type="button" className="ms-cc-page-btn" onClick={exportCsv}>
                Export
              </button>
              <button type="button" className="ms-cc-page-btn" onClick={() => window.print()}>
                Print
              </button>
            </div>
            <div className="ms-staff-toolbar-right">
              <Link className="ms-cc-page-btn" href="/app/imports">
                Import teachers (CSV / XLSX)
              </Link>
              <button type="button" className="ms-cc-page-btn" onClick={() => setView('hr')}>
                Add HR profile
              </button>
              <button
                type="button"
                className="ms-cc-page-btn ms-cc-page-btn--primary"
                onClick={() => {
                  resetAlerts();
                  setView('invite');
                }}
              >
                Invite staff
              </button>
            </div>
          </div>

          <div className="ms-staff-filters">
            <TextField
              id="staff-search"
              label="Search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name or email"
            />
            <label className="ms-staff-select" htmlFor="staff-role-filter">
              Role
              <select
                id="staff-role-filter"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
              >
                <option value="all">All roles</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="ms-staff-select" htmlFor="staff-status-filter">
              Status
              <select
                id="staff-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All</option>
                <option value="invited">Invited</option>
                <option value="active">Active</option>
                <option value="hr_only">HR only</option>
                <option value="inactive">Inactive</option>
                <option value="suspended">Suspended</option>
              </select>
            </label>
          </div>

          <DashBoard title="Directory" subtitle="Invited logins and HR-only profiles in this school">
          <div className="ms-plat-table-wrap ms-staff-table-wrap">
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Profile</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    Manage
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ color: 'var(--ms-muted)' }}>
                      No people yet. Invite a staff member, or add an HR-only profile.
                    </td>
                  </tr>
                ) : (
                  filtered.map((row) => (
                    <tr key={row.key}>
                      <td>{row.name}</td>
                      <td>{row.email ?? '—'}</td>
                      <td>{row.roleLabel}</td>
                      <td>{row.staffNumber ?? '—'}</td>
                      <td>
                        <span
                          className={
                            row.status === 'invited' || row.status === 'hr_only'
                              ? 'ms-sg-status ms-sg-status-pending'
                              : row.status === 'active'
                                ? 'ms-sg-status ms-sg-status-ok'
                                : 'ms-sg-status'
                          }
                        >
                          {STATUS_LABEL[row.status]}
                        </span>
                      </td>
                      <td>
                        {row.staffProfileId ? (
                          <Link href={`/app/staff/${row.staffProfileId}`}>Manage</Link>
                        ) : (
                          <span style={{ color: 'var(--ms-muted)' }}>Waiting</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <p className="ms-staff-count">
            {filtered.length} {filtered.length === 1 ? 'person' : 'people'}
            {staff.length ? ` · ${staff.length} HR profile${staff.length === 1 ? '' : 's'}` : ''}
          </p>
          </DashBoard>
        </>
      ) : null}

      {view === 'invite' ? (
        <DashBoard
          title="Invite a staff member"
          subtitle="They set a password from a one-time link. Email delivery is a later phase — copy the accept link after you send."
        >
          <div className="ms-staff-callout">
            <strong>Onboarding several teachers at once?</strong>
            <p>
              Student CSV and XLSX are on the import desk today.{' '}
              <Link href="/app/imports">Open imports</Link>. Staff number and specialty are added
              afterward from the staff member’s profile page.
            </p>
          </div>
          <form onSubmit={onInvite} className="ms-staff-form">
            <TextField
              id="invite-email"
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="off"
            />
            <label className="ms-staff-select" htmlFor="invite-role">
              Role
              <select id="invite-role" value={role} onChange={(e) => setRole(e.target.value)}>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="ms-staff-two">
              <TextField
                id="invite-given"
                label="First name (optional)"
                value={givenName}
                onChange={(e) => setGivenName(e.target.value)}
                maxLength={80}
              />
              <TextField
                id="invite-family"
                label="Last name (optional)"
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
                maxLength={80}
              />
            </div>
            <TextField
              id="invite-salary"
              label="Monthly salary in naira (optional)"
              inputMode="numeric"
              value={salary}
              onChange={(e) => setSalary(e.target.value.replace(/[^\d]/g, ''))}
              hint="Saved when they accept and used under Payroll. You can change it later on their staff page."
            />
            <div className="ms-staff-actions">
              <Button type="button" variant="secondary" onClick={() => setView('list')}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Sending…' : 'Send invitation'}
              </Button>
            </div>
          </form>
        </DashBoard>
      ) : null}

      {view === 'created' && created ? (
        <DashBoard
          title="Invitation created"
          subtitle={`Copy this link and send it to ${created.email}. It expires in 7 days and can only be used once.`}
        >
          <div className="ms-staff-callout">
            <label htmlFor="accept-link">Accept link</label>
            <div className="ms-staff-copy-row">
              <input id="accept-link" readOnly value={acceptUrl} />
              <Button type="button" variant="secondary" onClick={copyLink}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p>
              We don’t store this link — once you leave this page it can’t be shown again.
            </p>
          </div>
          <div className="ms-staff-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setCreated(null);
                setView('invite');
              }}
            >
              Invite another
            </Button>
            <Button
              type="button"
              onClick={() => {
                setCreated(null);
                setView('list');
              }}
            >
              View staff
            </Button>
          </div>
        </DashBoard>
      ) : null}

      {view === 'hr' ? (
        <DashBoard
          title="Add an HR profile"
          subtitle="School-local record without a login. Use for payroll or assignments, then link an invited account later."
        >
          <form onSubmit={onCreateHr} className="ms-staff-form">
            <div className="ms-staff-two">
              <TextField
                id="staff-given"
                label="Given name"
                value={hrGiven}
                onChange={(e) => setHrGiven(e.target.value)}
                required
                maxLength={80}
              />
              <TextField
                id="staff-family"
                label="Family name"
                value={hrFamily}
                onChange={(e) => setHrFamily(e.target.value)}
                required
                maxLength={80}
              />
            </div>
            <div className="ms-staff-two">
              <TextField
                id="staff-title"
                label="Job title"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="Mathematics teacher"
                maxLength={80}
              />
              <TextField
                id="staff-dept"
                label="Department"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Secondary"
                maxLength={80}
              />
            </div>
            <TextField
              id="staff-started"
              label="Started on"
              type="date"
              value={startedOn}
              onChange={(e) => setStartedOn(e.target.value)}
              hint="Employment start date, optional."
            />
            <label className="ms-staff-select" htmlFor="staff-account">
              Linked teacher account (optional)
              <select
                id="staff-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">None</option>
                {unlinkedTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayName} ({t.email})
                  </option>
                ))}
              </select>
            </label>
            <div className="ms-staff-actions">
              <Button type="button" variant="secondary" onClick={() => setView('list')}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Create staff'}
              </Button>
            </div>
          </form>
        </DashBoard>
      ) : null}
    </div>
  );
}
