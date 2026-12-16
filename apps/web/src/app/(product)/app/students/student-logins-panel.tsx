'use client';

import { FormEvent, useEffect, useId, useMemo, useState } from 'react';
import { Alert, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Row = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  loginState: string;
};

function loginStateLabel(state: string): string {
  if (state === 'none') return 'No access';
  if (state === 'active') return 'Active';
  if (state === 'disabled') return 'Disabled';
  return state.replace(/_/g, ' ');
}

/** Shows login state and calls the existing school-admin provision route. */
export function StudentLoginsPanel() {
  const uid = useId();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');

  const withoutLogin = useMemo(
    () => rows.filter((r) => r.loginState === 'none'),
    [rows],
  );
  const withLogin = rows.length - withoutLogin.length;

  async function load() {
    const res = await browserApi('/students/portal-accounts', { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Student logins are available to a school administrator.');
      return;
    }
    const body = (await res.json()) as { accounts?: Row[] };
    setRows(body.accounts ?? []);
    setError(null);
  }

  useEffect(() => {
    void load();
  }, []);

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    setMessage(null);
    setError(null);
    setBusy(true);
    try {
      const res = await browserApi('/portals/access/student', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ studentId, email, password, displayName }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(data.message ?? 'Login was not created.');
        return;
      }
      setMessage('Student login created for this school.');
      setStudentId('');
      setPassword('');
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ms-stu-logins" aria-label="Student portal access">
      <div className="ms-stu-panel ms-stu-logins-panel">
        <header className="ms-stu-panel-head">
          <div className="ms-stu-logins-head-copy">
            <p className="ms-stu-logins-kicker">Portal access</p>
            <h2>Student portal access</h2>
          </div>
          <div className="ms-stu-logins-head-meta" aria-live="polite">
            <span className="ms-stu-logins-stat">
              <strong>{withLogin}</strong>
              <span>With access</span>
            </span>
            <span className="ms-stu-logins-stat">
              <strong>{withoutLogin.length}</strong>
              <span>Still need access</span>
            </span>
          </div>
        </header>

        <p className="ms-stu-logins-lede">
          School-local pupil portal accounts. Create access only for pupils who should sign in to this school&apos;s
          student portal — separate from guardian accounts.
        </p>

        {error ? <Alert tone="error">{error}</Alert> : null}
        {message ? <Alert tone="info">{message}</Alert> : null}

        <div className="ms-stu-logins-body">
          <article className="ms-stu-logins-card" aria-labelledby={`${uid}-status`}>
            <h3 id={`${uid}-status`}>Access status</h3>
            {rows.length === 0 ? (
              <p className="ms-stu-logins-empty">No pupils loaded yet, or none in the directory.</p>
            ) : (
              <div className="ms-stu-table-wrap ms-stu-logins-table-wrap">
                <table className="ms-stu-table">
                  <thead>
                    <tr>
                      <th scope="col">Admission no.</th>
                      <th scope="col">Name</th>
                      <th scope="col">Access</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.studentId}>
                        <td>{row.admissionNumber}</td>
                        <td>
                          {row.givenName} {row.familyName}
                        </td>
                        <td>
                          <span className="ms-stu-logins-pill" data-state={row.loginState}>
                            {loginStateLabel(row.loginState)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>

          <article className="ms-stu-logins-card ms-stu-logins-create" aria-labelledby={`${uid}-create`}>
            <h3 id={`${uid}-create`}>Create portal access</h3>
            <p className="ms-stu-logins-create-hint">
              Pupils listed here do not have a portal login yet. You set the email and initial password.
            </p>
            <form className="ms-stu-logins-form" onSubmit={onSubmit}>
              <label className="ms-field" htmlFor={`${uid}-pupil`}>
                <span className="ms-label">Pupil</span>
                <SelectMenu
                  id={`${uid}-pupil`}
                  className="ms-input"
                  value={studentId}
                  required
                  disabled={busy || withoutLogin.length === 0}
                  onChange={setStudentId}
                  options={[
                    { value: '', label: withoutLogin.length === 0 ? 'No pupils without login' : 'Choose pupil' },
                    ...withoutLogin.map((r) => ({
                      value: String(r.studentId),
                      label: `${r.admissionNumber} · ${r.givenName} ${r.familyName}`,
                    })),
                  ]}
                />
              </label>
              <TextField
                label="Email"
                name="email"
                type="email"
                autoComplete="off"
                value={email}
                disabled={busy}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <TextField
                label="Display name"
                name="displayName"
                value={displayName}
                disabled={busy}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
              <TextField
                label="Password"
                name="password"
                type="password"
                autoComplete="new-password"
                value={password}
                disabled={busy}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <div className="ms-stu-logins-actions">
                <button type="submit" className="ms-led-primary" disabled={busy || withoutLogin.length === 0}>
                  {busy ? 'Creating…' : 'Create access'}
                </button>
              </div>
            </form>
          </article>
        </div>
      </div>
    </section>
  );
}