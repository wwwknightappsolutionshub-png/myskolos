'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { staffDirectorySummary } from './staff-summary';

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
  jobTitle?: string | null;
  department?: string | null;
  phone?: string | null;
  employmentStatus?: string | null;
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

const PAGE_SIZE = 25;

const FALLBACK_ROLES: InviteRole[] = [
  { id: 'teacher', label: 'Teacher' },
  { id: 'school_admin', label: 'School lead' },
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
  satisfactionAverage = null,
  satisfactionResponses = 0,
}: {
  staff: Staff[];
  teacherAccounts: Teacher[];
  members: Member[];
  inviteRoles: InviteRole[];
  satisfactionAverage?: number | null;
  satisfactionResponses?: number;
}) {
  const [view, setView] = useState<View>('list');
  const [staff, setStaff] = useState(initialStaff);
  const [members, setMembers] = useState(initialMembers);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [page, setPage] = useState(0);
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

  const summary = useMemo(() => staffDirectorySummary(members), [members]);
  const departments = useMemo(
    () =>
      Array.from(
        new Set(members.map((m) => m.department?.trim()).filter((value): value is string => Boolean(value))),
      ).sort((a, b) => a.localeCompare(b)),
    [members],
  );
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== 'all' && m.roleId !== roleFilter) return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (departmentFilter !== 'all' && (m.department ?? '') !== departmentFilter) return false;
      if (!needle) return true;
      const hay = `${m.name} ${m.email ?? ''} ${m.staffNumber ?? ''} ${m.department ?? ''} ${m.jobTitle ?? ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [members, q, roleFilter, statusFilter, departmentFilter]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  useEffect(() => {
    setPage(0);
  }, [q, roleFilter, statusFilter, departmentFilter]);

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
    const header = ['Name', 'Staff number', 'Department', 'Role', 'Email', 'Phone', 'Status'];
    const rows = filtered.map((m) => [
      m.name,
      m.staffNumber ?? '',
      m.department ?? '',
      m.roleLabel,
      m.email ?? '',
      m.phone ?? '',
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
          <section className="ms-staff-card ms-staff-card--actions" aria-label="Staff actions">
            <header className="ms-staff-card__head">
              <div>
                <p className="ms-staff-card__kicker">Actions</p>
                <h2>Manage people</h2>
              </div>
            </header>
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
          </section>

          <section className="ms-staff-card ms-staff-card--overview" aria-label="Staff counts">
            <header className="ms-staff-card__head">
              <div>
                <p className="ms-staff-card__kicker">Overview</p>
                <h2>Headcount</h2>
              </div>
            </header>
            <div className="ms-staff-kpis">
            <article>
              <span>Total</span>
              <strong>{summary.total}</strong>
            </article>
            <article>
              <span>Active</span>
              <strong>{summary.active}</strong>
            </article>
            <article>
              <span>Invited</span>
              <strong>{summary.invited}</strong>
            </article>
            <article>
              <span>Inactive</span>
              <strong>{summary.inactive}</strong>
            </article>
            <article>
              <span>Suspended</span>
              <strong>{summary.suspended}</strong>
            </article>
            <article>
              <span>HR only</span>
              <strong>{summary.hrOnly}</strong>
            </article>
            </div>
            <p className="ms-staff-note">
              Counts use the staff records in this school.
              {satisfactionAverage != null
                ? ` Staff satisfaction (stored responses): ${satisfactionAverage} / 5 from ${satisfactionResponses} response${satisfactionResponses === 1 ? '' : 's'}.`
                : ' No staff satisfaction responses yet — staff can rate when a survey is open.'}
            </p>
          </section>

          <div className="ms-staff-directory-grid">
          <section className="ms-staff-card ms-staff-card--directory" aria-label="Staff directory">
            <header className="ms-staff-card__head">
              <div>
                <p className="ms-staff-card__kicker">Directory</p>
                <h2>People in this school</h2>
              </div>
            </header>
            <p className="ms-staff-card__lede">
              Invited logins and HR-only profiles. Open Manage for contracts, salary, and assignments.
            </p>
          <div className="ms-staff-filters">
            <TextField
              id="staff-search"
              label="Search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, email, or staff number"
            />
            <label className="ms-staff-select" htmlFor="staff-role-filter">
              Role
              <SelectMenu id="staff-role-filter" value={roleFilter} onChange={setRoleFilter} options={[{ value: "all", label: "All roles" }, ...roles.map((r) => ({ value: String(r.id), label: r.label }))]} />
            </label>
            <label className="ms-staff-select" htmlFor="staff-status-filter">
              Status
              <SelectMenu id="staff-status-filter" value={statusFilter} onChange={setStatusFilter} options={[{ value: "all", label: "All" }, { value: "invited", label: "Invited" }, { value: "active", label: "Active" }, { value: "hr_only", label: "HR only" }, { value: "inactive", label: "Inactive" }, { value: "suspended", label: "Suspended" }]} />
            </label>
            <label className="ms-staff-select" htmlFor="staff-department-filter">
              Department
              <SelectMenu id="staff-department-filter" value={departmentFilter} onChange={setDepartmentFilter} options={[{ value: "all", label: "All departments" }, ...departments.map((name) => ({ value: String(name), label: name }))]} />
            </label>
          </div>

          <div className="ms-plat-table-wrap ms-staff-table-wrap">
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Staff number</th>
                  <th scope="col">Department</th>
                  <th scope="col">Role</th>
                  <th scope="col">Email</th>
                  <th scope="col">Phone</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    Manage
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ color: 'var(--ms-muted)' }}>
                      {members.length === 0
                        ? 'No people yet. Invite a staff member, or add an HR-only profile.'
                        : 'No people match this search.'}
                    </td>
                  </tr>
                ) : (
                  visible.map((row) => (
                    <tr key={row.key}>
                      <td>{row.name}</td>
                      <td>{row.staffNumber ?? '—'}</td>
                      <td>{row.department ?? '—'}</td>
                      <td>{row.roleLabel}</td>
                      <td>{row.email ?? '—'}</td>
                      <td>{row.phone ?? '—'}</td>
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
            Showing {visible.length} of {filtered.length}
            {filtered.length !== members.length ? ` matching · ${members.length} in this school` : ''}
          </p>
          {pageCount > 1 ? (
            <div className="ms-staff-pager">
              <button type="button" disabled={page === 0} onClick={() => setPage((n) => Math.max(0, n - 1))}>
                Previous
              </button>
              <span>
                Page {page + 1} of {pageCount}
              </span>
              <button
                type="button"
                disabled={page + 1 >= pageCount}
                onClick={() => setPage((n) => Math.min(pageCount - 1, n + 1))}
              >
                Next
              </button>
            </div>
          ) : null}
          </section>
          <aside className="ms-staff-card ms-staff-card--side" aria-label="Role summary">
            <header className="ms-staff-card__head">
              <div>
                <p className="ms-staff-card__kicker">Summary</p>
                <h2>By role</h2>
              </div>
            </header>
            <p>Teacher logins {summary.teaching}</p>
            <p>Other staff logins {summary.nonTeaching}</p>
            <p>HR only {summary.hrOnly}</p>
            <p className="ms-staff-side-muted">Sex is not recorded on staff profiles.</p>
          </aside>
          </div>
        </>
      ) : null}

      {view === 'invite' ? (
        <section className="ms-staff-card ms-staff-card--flow">
          <header className="ms-staff-card__head">
            <div>
              <p className="ms-staff-card__kicker">Invite</p>
              <h2>Invite a staff member</h2>
            </div>
          </header>
          <p className="ms-staff-card__lede">
            They set a password from a one-time link. Email delivery is a later phase — copy the accept
            link after you send.
          </p>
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
              <SelectMenu id="invite-role" value={role} onChange={setRole} options={[...roles.map((r) => ({ value: String(r.id), label: r.label }))]} />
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
        </section>
      ) : null}

      {view === 'created' && created ? (
        <section className="ms-staff-card ms-staff-card--flow">
          <header className="ms-staff-card__head">
            <div>
              <p className="ms-staff-card__kicker">Invitation</p>
              <h2>Invitation created</h2>
            </div>
          </header>
          <p className="ms-staff-card__lede">
            Copy this link and send it to {created.email}. It expires in 7 days and can only be used once.
          </p>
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
        </section>
      ) : null}

      {view === 'hr' ? (
        <section className="ms-staff-card ms-staff-card--flow">
          <header className="ms-staff-card__head">
            <div>
              <p className="ms-staff-card__kicker">HR profile</p>
              <h2>Add an HR profile</h2>
            </div>
          </header>
          <p className="ms-staff-card__lede">
            School-local record without a login. Use for payroll or assignments, then link an invited
            account later.
          </p>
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
              <SelectMenu id="staff-account" value={accountId} onChange={setAccountId} options={[{ value: "", label: "None" }, ...unlinkedTeachers.map((t) => ({ value: String(t.id), label: `${t.displayName} (${t.email})` }))]} />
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
        </section>
      ) : null}
    </div>
  );
}
