'use client';

import { FormEvent, useId, useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Guardian = {
  id: string;
  givenName: string;
  familyName: string;
  email: string | null;
  phone: string | null;
  verificationState: string;
  linkedStudentCount: number;
};

type SortMode = 'name' | 'email' | 'linked';
type GuardianDetail = Guardian & {
  accountId: string | null;
  linkedStudents: Array<{
    studentId: string;
    admissionNumber: string;
    givenName: string;
    familyName: string;
  }>;
};

const PAGE_SIZE = 25;

function csvEscape(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

function downloadText(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function GuardiansClient({
  canEdit,
  initial,
}: {
  canEdit: boolean;
  initial: { guardians: Guardian[]; total: number };
}) {
  const uid = useId();
  const [items, setItems] = useState(initial.guardians);
  const [listTotal, setListTotal] = useState(initial.total);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<SortMode>('name');
  const [filterGiven, setFilterGiven] = useState('');
  const [filterFamily, setFilterFamily] = useState('');
  const [filterEmail, setFilterEmail] = useState('');
  const [filterPhone, setFilterPhone] = useState('');
  const [filterVerification, setFilterVerification] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [printStamp, setPrintStamp] = useState('');
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<GuardianDetail | null>(null);
  const [note, setNote] = useState('');

  const filtered = useMemo(() => {
    const given = filterGiven.trim().toLowerCase();
    const family = filterFamily.trim().toLowerCase();
    const email = filterEmail.trim().toLowerCase();
    const phone = filterPhone.trim().toLowerCase();
    let rows = items.filter((g) => {
      if (given && !g.givenName.toLowerCase().includes(given)) return false;
      if (family && !g.familyName.toLowerCase().includes(family)) return false;
      if (email && !(g.email ?? '').toLowerCase().includes(email)) return false;
      if (phone && !(g.phone ?? '').toLowerCase().includes(phone)) return false;
      if (filterVerification && g.verificationState !== filterVerification) return false;
      return true;
    });
    rows = [...rows].sort((a, b) => {
      if (sort === 'email') {
        return (a.email ?? '').localeCompare(b.email ?? '', undefined, { sensitivity: 'base' });
      }
      if (sort === 'linked') {
        return b.linkedStudentCount - a.linkedStudentCount || a.familyName.localeCompare(b.familyName);
      }
      const byFamily = a.familyName.localeCompare(b.familyName, undefined, { sensitivity: 'base' });
      if (byFamily !== 0) return byFamily;
      return a.givenName.localeCompare(b.givenName, undefined, { sensitivity: 'base' });
    });
    return rows;
  }, [items, filterGiven, filterFamily, filterEmail, filterPhone, filterVerification, sort]);

  async function loadList(nextQ = q, nextPage = page) {
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (nextQ.trim()) params.set('q', nextQ.trim());
      params.set('limit', String(PAGE_SIZE));
      params.set('offset', String(nextPage * PAGE_SIZE));
      const res = await browserApi(`/school/guardians?${params}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setError('Unable to load guardians.');
        return;
      }
      const data = (await res.json()) as { guardians: Guardian[]; total: number };
      setItems(data.guardians);
      setListTotal(data.total);
      setPage(nextPage);
    } finally {
      setBusy(false);
    }
  }

  async function search(e: FormEvent) {
    e.preventDefault();
    await loadList(q, 0);
  }

  async function openGuardian(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/school/guardians/${id}`, { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Unable to open guardian.');
        return;
      }
      const data = (await res.json()) as { guardian: GuardianDetail };
      setDetail(data.guardian);
      setNote('');
    } finally {
      setBusy(false);
    }
  }

  async function sendInApp(e: FormEvent) {
    e.preventDefault();
    if (!detail?.accountId || !note.trim()) {
      setError('This guardian has no portal login, so an in-app message cannot be sent.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const threadRes = await browserApi('/messaging/threads', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          subject: `Note for ${detail.givenName} ${detail.familyName}`,
          peerAccountId: detail.accountId,
        }),
      });
      if (!threadRes.ok) {
        setError('Could not open a message thread.');
        return;
      }
      const threadBody = (await threadRes.json()) as { thread?: { id: string } };
      const threadId = threadBody.thread?.id;
      if (!threadId) {
        setError('Could not open a message thread.');
        return;
      }
      const msgRes = await browserApi(`/messaging/threads/${threadId}/messages`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ body: note.trim() }),
      });
      if (!msgRes.ok) {
        setError('Message was not sent.');
        return;
      }
      setMessage('In-app message sent.');
      setNote('');
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const header = [
      'given_name',
      'family_name',
      'email',
      'phone',
      'verification',
      'linked_students',
    ];
    const lines = [header.join(',')];
    for (const g of filtered) {
      lines.push(
        [
          csvEscape(g.givenName),
          csvEscape(g.familyName),
          csvEscape(g.email ?? ''),
          csvEscape(g.phone ?? ''),
          csvEscape(g.verificationState),
          String(g.linkedStudentCount),
        ].join(','),
      );
    }
    downloadText(`guardians-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'));
  }

  function printDirectory() {
    setPrintStamp(new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC');
    window.setTimeout(() => window.print(), 0);
  }

  return (
    <div className="ms-gdn">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? (
        <Alert role="status">
          {message}
        </Alert>
      ) : null}

      <section className="ms-gdn-panel" aria-labelledby={`${uid}-dir`}>
        <div className="ms-gdn-panel-head">
          <div className="ms-gdn-title-row">
            <h2 id={`${uid}-dir`}>Guardians</h2>
            <span className="ms-gdn-count" aria-live="polite">
              {filtered.length}
              {listTotal !== items.length ? ` / ${listTotal}` : ''}
            </span>
          </div>
          <span className="ms-gdn-count ms-gdn-no-print">{listTotal} total</span>
        </div>
        <p className="ms-gdn-section-sub">
          School-local contacts only. Portal access needs an explicit link — matching email is never
          enough
          {listTotal !== items.length ? ` · loaded ${items.length} of ${listTotal}` : ''}.
        </p>

        <div className="ms-gdn-command ms-gdn-no-print">
          <form className="ms-gdn-command-find" onSubmit={search}>
            <div className="ms-gdn-find-field">
              <label className="ms-gdn-sr" htmlFor={`${uid}-q`}>
                Search name or email
              </label>
              <input
                id={`${uid}-q`}
                className="ms-input ms-gdn-find-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search name or email…"
                autoComplete="off"
              />
            </div>
            <div className="ms-gdn-find-field">
              <label className="ms-gdn-sr" htmlFor={`${uid}-sort`}>
                Sort directory
              </label>
              <select
                id={`${uid}-sort`}
                className="ms-input ms-gdn-find-select"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortMode)}
              >
                <option value="name">A–Z name</option>
                <option value="email">Email</option>
                <option value="linked">Linked students</option>
              </select>
            </div>
            <button type="submit" className="ms-gdn-btn-apply" disabled={busy}>
              Apply
            </button>
          </form>
          <div className="ms-gdn-toolstrip" role="group" aria-label="Directory tools">
            <button type="button" className="ms-gdn-tool" disabled={busy} onClick={exportCsv}>
              Export
            </button>
            <button type="button" className="ms-gdn-tool" disabled={busy} onClick={printDirectory}>
              Print
            </button>
          </div>
        </div>

        <div className="ms-gdn-table-wrap">
          <table className="ms-gdn-table">
            <thead>
              <tr>
                <th scope="col">First name</th>
                <th scope="col">Last name</th>
                <th scope="col">Email</th>
                <th scope="col">Phone</th>
                <th scope="col">Verification</th>
                <th scope="col">Linked students</th>
              </tr>
              <tr className="ms-gdn-filter-row ms-gdn-no-print">
                <th>
                  <input
                    className="ms-input ms-gdn-col-filter"
                    value={filterGiven}
                    onChange={(e) => setFilterGiven(e.target.value)}
                    placeholder="First name"
                    aria-label="Filter by first name"
                  />
                </th>
                <th>
                  <input
                    className="ms-input ms-gdn-col-filter"
                    value={filterFamily}
                    onChange={(e) => setFilterFamily(e.target.value)}
                    placeholder="Last name"
                    aria-label="Filter by last name"
                  />
                </th>
                <th>
                  <input
                    className="ms-input ms-gdn-col-filter"
                    value={filterEmail}
                    onChange={(e) => setFilterEmail(e.target.value)}
                    placeholder="Email"
                    aria-label="Filter by email"
                  />
                </th>
                <th>
                  <input
                    className="ms-input ms-gdn-col-filter"
                    value={filterPhone}
                    onChange={(e) => setFilterPhone(e.target.value)}
                    placeholder="Phone"
                    aria-label="Filter by phone"
                  />
                </th>
                <th>
                  <select
                    className="ms-input ms-gdn-col-filter"
                    value={filterVerification}
                    aria-label="Filter by verification"
                    onChange={(e) => setFilterVerification(e.target.value)}
                  >
                    <option value="">Any</option>
                    <option value="unverified">Unverified</option>
                    <option value="verified">Verified</option>
                  </select>
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr className="ms-gdn-empty-row">
                  <td colSpan={6}>
                    <div className="ms-gdn-empty-board">
                      <p className="ms-gdn-empty-title">
                        {items.length === 0 ? 'No guardians yet' : 'No matching guardians'}
                      </p>
                      <p className="ms-gdn-empty-copy">
                        {items.length === 0
                          ? 'Guardians appear when you enrol a student or process admissions. Columns and filters stay ready.'
                          : 'Adjust filters or search, then Apply.'}
                      </p>
                      {items.length === 0 ? (
                        <p className="ms-gdn-empty-copy">Open a student record to add a guardian.</p>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((g) => (
                  <tr key={g.id}>
                    <td>
                      <button
                        type="button"
                        className="ms-gdn-name-btn"
                        onClick={() => void openGuardian(g.id)}
                      >
                        {g.givenName}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ms-gdn-name-btn"
                        onClick={() => void openGuardian(g.id)}
                      >
                        {g.familyName}
                      </button>
                    </td>
                    <td>{g.email ?? '—'}</td>
                    <td className="ms-gdn-num">{g.phone ?? '—'}</td>
                    <td>
                      <span className={`ms-gdn-pill ms-gdn-pill-${g.verificationState}`}>
                        {g.verificationState}
                      </span>
                    </td>
                    <td className="ms-gdn-num">{g.linkedStudentCount}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="ms-gdn-pager ms-gdn-no-print">
          <span>
            Page {page + 1} of {Math.max(1, Math.ceil(listTotal / PAGE_SIZE))}
          </span>
          <button
            type="button"
            className="ms-gdn-tool"
            disabled={busy || page === 0}
            onClick={() => void loadList(q, page - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="ms-gdn-tool"
            disabled={busy || (page + 1) * PAGE_SIZE >= listTotal}
            onClick={() => void loadList(q, page + 1)}
          >
            Next
          </button>
        </div>
        <p className="ms-gdn-print-only">
          MySkolOS guardian directory
          {printStamp ? ` · printed ${printStamp}` : ''} · school-local data
        </p>
      </section>

      {detail ? (
        <div
          className="ms-gdn-modal-backdrop"
          role="presentation"
          onClick={() => !busy && setDetail(null)}
        >
          <div
            className="ms-gdn-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-g-title`}
            onClick={(ev) => ev.stopPropagation()}
          >
            <h2 id={`${uid}-g-title`} style={{ marginTop: 0, color: 'var(--ms-navy)' }}>
              {detail.givenName} {detail.familyName}
            </h2>
            <p style={{ color: 'var(--ms-muted)', marginTop: 0 }}>
              {detail.email ?? 'No email'}
              {detail.phone ? ` · ${detail.phone}` : ''}
            </p>
            <h3 style={{ color: 'var(--ms-navy)', fontSize: '0.95rem' }}>Linked students</h3>
            {detail.linkedStudents.length === 0 ? (
              <p>No linked students.</p>
            ) : (
              <ul>
                {detail.linkedStudents.map((s) => (
                  <li key={s.studentId}>
                    {s.givenName} {s.familyName} · {s.admissionNumber}
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={(e) => void sendInApp(e)}>
              <label htmlFor={`${uid}-note`}>
                In-app message
                <textarea
                  id={`${uid}-note`}
                  className="ms-input"
                  rows={4}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={!detail.accountId}
                  required
                />
              </label>
              {!detail.accountId ? (
                <p style={{ color: 'var(--ms-muted)' }}>
                  No portal login is linked, so a message cannot be sent from here.
                </p>
              ) : null}
              <div className="ms-staff-actions" style={{ marginTop: '0.75rem' }}>
                <button type="submit" className="ms-gdn-btn-primary" disabled={busy || !detail.accountId}>
                  Send message
                </button>
                <button type="button" className="ms-gdn-tool" onClick={() => setDetail(null)}>
                  Close
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {!canEdit ? (
        <div className="ms-gdn-no-print">
          <Alert>Only school administrators can manage the guardian directory.</Alert>
        </div>
      ) : null}
    </div>
  );
}
