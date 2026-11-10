'use client';

import { FormEvent, useCallback, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard, CtrlFlash, CtrlPage } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

const MEMBERSHIP_ROLES = [
  { id: 'teacher', label: 'Teacher' },
  { id: 'school_admin', label: 'Admin' },
  { id: 'bursar', label: 'Bursar' },
  { id: 'health_officer', label: 'Health officer' },
  { id: 'librarian', label: 'Librarian' },
  { id: 'house_master', label: 'House master' },
  { id: 'storekeeper', label: 'Storekeeper' },
  { id: 'driver', label: 'Driver' },
  { id: 'bus_coordinator', label: 'Bus coordinator' },
] as const;

function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function ControlUsersClient({ data }: { data: ControlBundle }) {
  const [invites, setInvites] = useState(data.invitations);
  const [menuOpen, setMenuOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [directOpen, setDirectOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdFlash, setCreatedFlash] = useState(false);
  const hideCreatedFlash = useCallback(() => setCreatedFlash(false), []);

  const [email, setEmail] = useState('');
  const [emailRole, setEmailRole] = useState('teacher');
  const [fullName, setFullName] = useState('');
  const [directEmail, setDirectEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [directRole, setDirectRole] = useState('teacher');

  const others = data.accounts.filter(
    (a) => a.status === 'active' && !a.roles.includes('parent') && !a.roles.includes('student'),
  );

  function closeMenus() {
    setMenuOpen(false);
  }

  function openEmail() {
    closeMenus();
    setDirectOpen(false);
    setEmailOpen(true);
  }

  function openDirect() {
    closeMenus();
    setEmailOpen(false);
    setDirectOpen(true);
  }

  async function postInvite(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi('/staff/invitations', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as {
        invitation?: { id: string; email: string; expiresAt: string };
        message?: string;
      };
      if (!res.ok || !json.invitation) throw new Error(json.message ?? 'Could not add staff');
      setInvites((prev) => [
        {
          id: json.invitation!.id,
          email: json.invitation!.email,
          invitedBy: 'You',
          sentAt: new Date().toISOString(),
          expiresAt: json.invitation!.expiresAt,
        },
        ...prev,
      ]);
      setCreatedFlash(true);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add staff');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function inviteByEmail(e: FormEvent) {
    e.preventDefault();
    const done = await postInvite({ email: email.trim(), role: emailRole });
    if (done) {
      setEmail('');
      setEmailRole('teacher');
      setEmailOpen(false);
    }
  }

  async function addDirectly(e: FormEvent) {
    e.preventDefault();
    const done = await postInvite({
      email: directEmail.trim(),
      role: directRole,
      fullName: fullName.trim(),
      phoneWhatsapp: phone.trim(),
      addressLine: address.trim(),
    });
    if (done) {
      setFullName('');
      setDirectEmail('');
      setPhone('');
      setAddress('');
      setDirectRole('teacher');
      setDirectOpen(false);
    }
  }

  async function cancel(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/school/control-centre/invitations/${id}/cancel`, { method: 'POST' });
      if (!res.ok) throw new Error('Could not cancel');
      setInvites((prev) => prev.filter((i) => i.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel');
    } finally {
      setBusy(false);
    }
  }

  async function newLink(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/school/control-centre/invitations/${id}/new-link`, { method: 'POST' });
      if (!res.ok) throw new Error('Could not make a new link');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make a new link');
    } finally {
      setBusy(false);
    }
  }

  const roleSelect = (value: string, onChange: (v: string) => void) => (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {MEMBERSHIP_ROLES.map((r) => (
        <option key={r.id} value={r.id}>
          {r.label}
        </option>
      ))}
    </select>
  );

  return (
    <CtrlPage
      title="Users"
      detail="Manage staff accounts for your school."
      actions={
        <div className="ms-staff-add">
          <button
            type="button"
            className="ms-led-primary"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen((v) => !v)}
          >
            + Add Staff
          </button>
          {menuOpen ? (
            <div className="ms-staff-add-menu" role="menu">
              <button type="button" role="menuitem" onClick={openEmail}>
                By Email
              </button>
              <button type="button" role="menuitem" onClick={openDirect}>
                Directly
              </button>
            </div>
          ) : null}
        </div>
      }
    >
      {error && !emailOpen && !directOpen ? <Alert tone="error">{error}</Alert> : null}
      <CtrlFlash
        open={createdFlash}
        message="Congratulations, member is created"
        onDone={hideCreatedFlash}
      />
      <p className="ms-ccpg-kicker">Active users</p>
      {others.length <= 1 ? (
        <div className="ms-ccpg-empty">No other users yet. Add staff to get started.</div>
      ) : (
        <CtrlCard>
          <ul className="ms-ccpg-list">
            {others.map((a) => (
              <li key={a.id}>
                <span>
                  {a.displayName} · {a.email}
                </span>
                <em>{a.roles.join(', ')}</em>
              </li>
            ))}
          </ul>
        </CtrlCard>
      )}
      <p className="ms-ccpg-kicker">Pending invitations</p>
      <CtrlCard>
        {invites.length === 0 ? (
          <p className="ms-ccpg-muted">None.</p>
        ) : (
          <table className="ms-ccpg-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Invited by</th>
                <th>Sent</th>
                <th>Expires</th>
                <th>Link</th>
              </tr>
            </thead>
            <tbody>
              {invites.map((inv) => (
                <tr key={inv.id}>
                  <td>{inv.email}</td>
                  <td>{inv.invitedBy}</td>
                  <td>{when(inv.sentAt)}</td>
                  <td>{when(inv.expiresAt)}</td>
                  <td>
                    <button type="button" className="ms-led-secondary" disabled={busy} onClick={() => void newLink(inv.id)}>
                      New link
                    </button>{' '}
                    <button type="button" className="ms-ccpg-danger" disabled={busy} onClick={() => void cancel(inv.id)}>
                      Cancel
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CtrlCard>

      {emailOpen ? (
        <div className="ms-staff-modal" role="dialog" aria-labelledby="staff-email-title">
          <form className="ms-staff-modal-card" onSubmit={(e) => void inviteByEmail(e)}>
            <h2 id="staff-email-title">Add staff by email</h2>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <label className="ms-ccpg-label">
              Email address
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@school.ng"
              />
            </label>
            <label className="ms-ccpg-label">
              Membership role
              {roleSelect(emailRole, setEmailRole)}
            </label>
            <div className="ms-staff-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setEmailOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary" disabled={busy || !email.trim()}>
                Send invite
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {directOpen ? (
        <div className="ms-staff-modal" role="dialog" aria-labelledby="staff-direct-title">
          <form className="ms-staff-modal-card" onSubmit={(e) => void addDirectly(e)}>
            <h2 id="staff-direct-title">Add staff directly</h2>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <label className="ms-ccpg-label">
              Full name
              <input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </label>
            <label className="ms-ccpg-label">
              Email address
              <input
                type="email"
                required
                value={directEmail}
                onChange={(e) => setDirectEmail(e.target.value)}
              />
            </label>
            <label className="ms-ccpg-label">
              Phone number (WhatsApp)
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+2348012345678"
              />
            </label>
            <label className="ms-ccpg-label">
              Physical address
              <input required value={address} onChange={(e) => setAddress(e.target.value)} />
            </label>
            <label className="ms-ccpg-label">
              Membership role
              {roleSelect(directRole, setDirectRole)}
            </label>
            <div className="ms-staff-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setDirectOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="ms-led-primary"
                disabled={busy || !fullName.trim() || !directEmail.trim() || !phone.trim() || !address.trim()}
              >
                Submit
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </CtrlPage>
  );
}
