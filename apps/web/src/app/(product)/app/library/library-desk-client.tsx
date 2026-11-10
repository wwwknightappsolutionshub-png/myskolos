'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { LibraryIssueForm } from '../portal/family-tools-client';

type Title = {
  id: string;
  title: string;
  author: string;
  category: string;
  subject: string;
  copyCount: number;
  availableCount: number;
};

type Loan = {
  id: string;
  studentName: string;
  title: string;
  accession: string;
  borrowedOn: string;
  dueOn: string;
  overdue: boolean;
  fineKobo?: number;
  chargeId?: string | null;
  chargeStatus?: string | null;
};

export function LibraryCatalogueBoard() {
  const [error, setError] = useState('');
  const [titles, setTitles] = useState<Title[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copies, setCopies] = useState(['']);
  const load = useCallback(async () => {
    const res = await browserApi('/portal/library/catalog', { csrf: false });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(body.message || body.code || 'Catalogue is not available.');
      return;
    }
    const data = (await res.json()) as { titles: Title[] };
    setTitles(data.titles);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function saveTitle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    const res = await browserApi('/portal/library/catalog', {
      method: 'POST',
      body: JSON.stringify({
        title: String(form.get('title') ?? ''),
        author: String(form.get('author') ?? ''),
        category: String(form.get('category') ?? ''),
        subject: String(form.get('subject') ?? ''),
        copies: copies.map((row) => row.trim()).filter(Boolean),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(body.message || body.code || 'The title was not saved.');
      return;
    }
    setOpen(false);
    setCopies(['']);
    await load();
  }

  return (
    <section className="ms-desk-panel">
      <header className="ms-desk-panel-head">
        <div>
          <h2>Titles on the shelf</h2>
          <p>Add a bibliographic record and at least one accession copy.</p>
        </div>
        <button type="button" className="ms-led-primary" onClick={() => setOpen(true)}>
          +Add New
        </button>
      </header>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {open ? (
        <div className="ms-led-modal-root">
          <button type="button" className="ms-led-modal-backdrop" aria-label="Close" onClick={() => setOpen(false)} />
          <div className="ms-led-modal ms-transport-modal" role="dialog" aria-modal="true" aria-labelledby="lib-add-title">
            <div className="ms-led-modal-head">
              <h2 id="lib-add-title">Add a title</h2>
              <button type="button" className="ms-led-modal-close" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
            <div className="ms-led-modal-body">
              {error ? <Alert tone="error">{error}</Alert> : null}
              <form className="ms-hostel-stack" onSubmit={(event) => void saveTitle(event)}>
                <TextField id="lib-title" name="title" label="Title" required maxLength={200} />
                <TextField id="lib-author" name="author" label="Author" maxLength={160} />
                <TextField id="lib-category" name="category" label="Category" maxLength={80} hint="Fiction, textbook, or another school label." />
                <TextField id="lib-subject" name="subject" label="Subject" maxLength={80} />
                {copies.map((value, index) => (
                  <TextField
                    key={index}
                    id={`lib-acc-${index}`}
                    label={index === 0 ? 'Accession number' : `Accession ${index + 1}`}
                    required={index === 0}
                    maxLength={40}
                    value={value}
                    onChange={(event) =>
                      setCopies((rows) => rows.map((row, i) => (i === index ? event.target.value : row)))
                    }
                    hint={index === 0 ? 'Unique school stamp on this physical copy.' : undefined}
                  />
                ))}
                <button
                  type="button"
                  className="ms-led-secondary"
                  onClick={() => setCopies((rows) => [...rows, ''])}
                >
                  Add another copy
                </button>
                <button type="submit" className="ms-led-primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Save title'}
                </button>
              </form>
            </div>
          </div>
        </div>
      ) : null}
      <div className="ms-table-wrap">
        <table className="ms-hostel-table ms-store-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Author</th>
              <th>Category</th>
              <th>On shelf</th>
            </tr>
          </thead>
          <tbody>
            {titles.length === 0 ? (
              <tr>
                <td colSpan={4}>No titles in the catalogue yet.</td>
              </tr>
            ) : (
              titles.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.title}
                    <div className="ms-led-meta">{row.subject}</div>
                  </td>
                  <td>{row.author || '—'}</td>
                  <td>{row.category || '—'}</td>
                  <td>
                    {row.availableCount} / {row.copyCount}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function LibraryLoansBoard({ overdueOnly }: { overdueOnly?: boolean }) {
  const [error, setError] = useState('');
  const [loans, setLoans] = useState<Loan[]>([]);
  const load = useCallback(async () => {
    const qs = overdueOnly ? '?overdue=1' : '';
    const res = await browserApi(`/portal/library/loans${qs}`, { csrf: false });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(body.message || body.code || 'Loans are not available.');
      return;
    }
    const data = (await res.json()) as { loans: Loan[] };
    setLoans(data.loans);
  }, [overdueOnly]);
  useEffect(() => {
    void load();
  }, [load]);

  async function markReturned(id: string) {
    const res = await browserApi(`/portal/library/loans/${id}/return`, { method: 'POST', body: JSON.stringify({}) });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(body.message || body.code || 'Return was not saved.');
      return;
    }
    await load();
  }

  async function setFine(id: string) {
    const raw = window.prompt(
      'Fine amount in naira. This creates a pending school charge on the pupil’s fee account (not a live payment).',
      '0',
    );
    if (raw == null) return;
    const naira = Number(raw);
    if (!Number.isFinite(naira) || naira < 0) {
      setError('Enter a valid naira amount.');
      return;
    }
    const reason = window.prompt('Reason for this fine', 'Overdue') ?? '';
    const res = await browserApi(`/portal/library/loans/${id}/fine`, {
      method: 'PATCH',
      body: JSON.stringify({ amountKobo: Math.round(naira * 100), reason }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(body.message || body.code || 'Fine was not saved.');
      return;
    }
    await load();
  }

  return (
    <section className="ms-desk-panel">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="ms-table-wrap">
        <table className="ms-hostel-table ms-store-table">
          <thead>
            <tr>
              <th>Pupil</th>
              <th>Title</th>
              <th>Due</th>
              <th>Fine</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loans.length === 0 ? (
              <tr>
                <td colSpan={5}>{overdueOnly ? 'No overdue loans.' : 'No open loans.'}</td>
              </tr>
            ) : (
              loans.map((row) => (
                <tr key={row.id}>
                  <td>{row.studentName}</td>
                  <td>
                    {row.title}
                    <div className="ms-led-meta">{row.accession}</div>
                  </td>
                  <td>
                    {row.dueOn}
                    {row.overdue ? ' · overdue' : ''}
                  </td>
                  <td>
                    {((row.fineKobo ?? 0) / 100).toFixed(2)}
                    {row.chargeStatus ? ` · ${row.chargeStatus}` : ''}
                  </td>
                  <td>
                    {overdueOnly ? (
                      <button
                        type="button"
                        className="ms-led-secondary"
                        onClick={() => void setFine(row.id)}
                      >
                        Set fine
                      </button>
                    ) : (
                      <button type="button" className="ms-led-secondary" onClick={() => void markReturned(row.id)}>
                        Mark returned
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function LibraryIssueBoard() {
  return (
    <section className="ms-desk-panel">
      <p className="ms-medics-note">Issue a physical copy. Fines stay staff-adjusted. Families see open loans on the child page.</p>
      <LibraryIssueForm />
    </section>
  );
}

type HoldRow = {
  id: string;
  studentName: string;
  title: string;
  status: string;
  accession: string | null;
};

export function LibraryHoldsBoard() {
  const [error, setError] = useState('');
  const [holds, setHolds] = useState<HoldRow[]>([]);
  const [titles, setTitles] = useState<Title[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [h, t] = await Promise.all([
      browserApi('/portal/library/holds', { csrf: false }),
      browserApi('/portal/library/catalog', { csrf: false }),
    ]);
    if (!h.ok) {
      const body = (await h.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(body.message || body.code || 'Holds are not available.');
      return;
    }
    const holdData = (await h.json()) as { holds: HoldRow[] };
    setHolds(holdData.holds);
    if (t.ok) {
      const cat = (await t.json()) as { titles: Title[] };
      setTitles(cat.titles);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function place(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    const res = await browserApi('/portal/library/holds', {
      method: 'POST',
      body: JSON.stringify({
        titleId: String(form.get('titleId') ?? ''),
        studentId: String(form.get('studentId') ?? ''),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(body.message || body.code || 'Hold was not saved.');
      return;
    }
    event.currentTarget.reset();
    await load();
  }

  async function cancel(id: string) {
    const res = await browserApi(`/portal/library/holds/${id}/cancel`, { method: 'POST', body: JSON.stringify({}) });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(body.message || body.code || 'Hold was not cancelled.');
      return;
    }
    await load();
  }

  return (
    <section className="ms-desk-panel">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <form className="ms-hostel-stack" onSubmit={(e) => void place(e)}>
        <label className="ms-field">
          <span className="ms-label">Title</span>
          <select className="ms-input" name="titleId" required>
            <option value="">Choose a title</option>
            {titles.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
        <TextField id="hold-student" name="studentId" label="Pupil id" required />
        <button type="submit" className="ms-led-primary" disabled={busy}>
          Place hold
        </button>
      </form>
      <div className="ms-table-wrap">
        <table className="ms-hostel-table ms-store-table">
          <thead>
            <tr>
              <th>Pupil</th>
              <th>Title</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {holds.length === 0 ? (
              <tr>
                <td colSpan={4}>No open holds.</td>
              </tr>
            ) : (
              holds.map((row) => (
                <tr key={row.id}>
                  <td>{row.studentName}</td>
                  <td>
                    {row.title}
                    {row.accession ? <div className="ms-led-meta">{row.accession}</div> : null}
                  </td>
                  <td>{row.status}</td>
                  <td>
                    <button type="button" className="ms-led-secondary" onClick={() => void cancel(row.id)}>
                      Cancel
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
