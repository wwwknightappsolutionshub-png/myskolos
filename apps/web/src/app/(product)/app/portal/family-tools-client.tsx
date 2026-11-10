'use client';

import { FormEvent, useState, type ReactNode } from 'react';
import { browserApi } from '@/lib/browser-api';

export function PickupForm({ studentId }: { studentId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const res = await browserApi(`/portal/children/${studentId}/pickup`, {
      method: 'POST',
      body: JSON.stringify({
        fullName: String(fd.get('fullName') ?? ''),
        phone: String(fd.get('phone') ?? '') || undefined,
        relationship: String(fd.get('relationship') ?? ''),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not add collector.');
      return;
    }
    window.location.reload();
  }
  return (
    <form className="ms-child-form" onSubmit={(e) => void onSubmit(e)}>
      {error ? <p className="ms-child-form-err">{error}</p> : null}
      <input name="fullName" required maxLength={120} placeholder="Collector full name" />
      <input name="relationship" required maxLength={40} placeholder="Relationship" />
      <input name="phone" maxLength={40} placeholder="Phone (optional)" />
      <button type="submit" disabled={busy}>
        Add collector
      </button>
    </form>
  );
}

function FamilyModal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="ms-led-modal-root">
      <button type="button" className="ms-led-modal-backdrop" aria-label="Close" onClick={onClose} />
      <div
        className={`ms-led-modal ms-transport-modal${wide ? ' ms-loan-modal' : ''}`}
        role="dialog"
        aria-modal="true"
      >
        <div className="ms-led-modal-head">
          <h2>{title}</h2>
          <button type="button" className="ms-led-modal-close" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="ms-led-modal-body">{children}</div>
      </div>
    </div>
  );
}

export function LeaveRequestButton({
  studentId,
  studentName,
}: {
  studentId: string;
  studentName: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const res = await browserApi(`/portal/children/${studentId}/exeats`, {
      method: 'POST',
      body: JSON.stringify({
        leaveOn: String(fd.get('leaveOn') ?? ''),
        leaveAt: String(fd.get('leaveAt') ?? '').slice(0, 5),
        comments: String(fd.get('comments') ?? '') || undefined,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not request leave.');
      return;
    }
    window.location.reload();
  }
  return (
    <>
      <button type="button" className="ms-child-mini" onClick={() => setOpen(true)}>
        + New Request
      </button>
      {open ? (
        <FamilyModal
          title={`Request Leave / Exeats for ${studentName}`}
          onClose={() => setOpen(false)}
        >
          <form className="ms-child-form" onSubmit={(e) => void onSubmit(e)}>
            {error ? <p className="ms-child-form-err">{error}</p> : null}
            <label>
              Date
              <input name="leaveOn" type="date" required />
            </label>
            <label>
              Time
              <input name="leaveAt" type="time" required />
            </label>
            <label>
              Other comments
              <textarea name="comments" maxLength={500} rows={3} />
            </label>
            <button type="submit" disabled={busy}>
              Submit
            </button>
          </form>
        </FamilyModal>
      ) : null}
    </>
  );
}

type CatalogTitle = {
  id: string;
  title: string;
  author: string;
  category: string;
  subject: string;
  copyCount: number;
  availableCount: number;
};

export function LoanRequestButton({ studentId }: { studentId: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [titles, setTitles] = useState<CatalogTitle[]>([]);
  const [titleId, setTitleId] = useState('');
  const [author, setAuthor] = useState('');
  const [category, setCategory] = useState('');
  const [subject, setSubject] = useState('');
  const [loanOn, setLoanOn] = useState('');
  const [returnOn, setReturnOn] = useState('');

  async function loadCatalog() {
    const res = await browserApi(`/portal/children/${studentId}/library-catalog`, {
      method: 'GET',
      csrf: false,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not load the library list.');
      setTitles([]);
      return;
    }
    const body = (await res.json()) as { titles: CatalogTitle[] };
    setTitles(body.titles ?? []);
  }

  function applyBook(book: CatalogTitle) {
    setTitleId(book.id);
    setAuthor(book.author);
    setCategory(book.category);
    setSubject(book.subject);
  }

  const authors = [...new Set(titles.map((t) => t.author).filter(Boolean))];
  const categories = [...new Set(titles.map((t) => t.category).filter(Boolean))];
  const subjects = [...new Set(titles.map((t) => t.subject).filter(Boolean))];
  const visible = titles.filter((t) => {
    if (author && t.author !== author) return false;
    if (category && t.category !== category) return false;
    if (subject && t.subject !== subject) return false;
    return true;
  });

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const selected = titles.find((t) => t.id === titleId);
    if (!selected) {
      setError('Choose a book from the library list.');
      return;
    }
    if (!loanOn || !returnOn) {
      setError('Loan date and return date are required.');
      return;
    }
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const res = await browserApi(`/portal/children/${studentId}/library-requests`, {
      method: 'POST',
      body: JSON.stringify({
        titleId: selected.id,
        title: selected.title,
        author: selected.author || undefined,
        category: selected.category || undefined,
        subject: selected.subject || undefined,
        loanOn,
        returnOn,
        comments: String(fd.get('comments') ?? '') || undefined,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not request a loan.');
      return;
    }
    window.location.reload();
  }

  return (
    <>
      <button
        type="button"
        className="ms-child-mini"
        onClick={() => {
          setOpen(true);
          setError(null);
          void loadCatalog();
        }}
      >
        Open loan
      </button>
      {open ? (
        <FamilyModal title="Request a library loan" wide onClose={() => setOpen(false)}>
          <form className="ms-child-form ms-loan-form" onSubmit={(e) => void onSubmit(e)}>
            {error ? <p className="ms-child-form-err">{error}</p> : null}
            <div className="ms-loan-catalog">
              <p className="ms-led-meta">Available books in this school library</p>
              {titles.length === 0 ? (
                <p className="ms-about-empty">
                  No titles are in the library yet. Ask the librarian to add books, then try again.
                </p>
              ) : (
                <div className="ms-plat-table-wrap">
                  <table className="ms-plat-table ms-loan-table">
                    <thead>
                      <tr>
                        <th>Book title</th>
                        <th>Author</th>
                        <th>Category</th>
                        <th>Subject</th>
                        <th>Copies free</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.length === 0 ? (
                        <tr>
                          <td colSpan={5}>No books match those filters.</td>
                        </tr>
                      ) : (
                        visible.map((book) => (
                          <tr
                            key={book.id}
                            className={titleId === book.id ? 'is-on' : undefined}
                            onClick={() => applyBook(book)}
                          >
                            <td>{book.title}</td>
                            <td>{book.author || '—'}</td>
                            <td>{book.category || '—'}</td>
                            <td>{book.subject || '—'}</td>
                            <td>
                              {book.availableCount}/{book.copyCount}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="ms-loan-grid">
              <label>
                Book Title
                <select
                  value={titleId}
                  onChange={(e) => {
                    const next = titles.find((t) => t.id === e.target.value);
                    if (next) applyBook(next);
                    else setTitleId('');
                  }}
                  required
                >
                  <option value="">Select a title</option>
                  {visible.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Author
                <select
                  value={author}
                  onChange={(e) => {
                    setAuthor(e.target.value);
                    setTitleId('');
                  }}
                >
                  <option value="">All authors</option>
                  {authors.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Book Category
                <select
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    setTitleId('');
                  }}
                >
                  <option value="">All categories</option>
                  {categories.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Subjects
                <select
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setTitleId('');
                  }}
                >
                  <option value="">All subjects</option>
                  {subjects.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Loan Date
                <input type="date" value={loanOn} onChange={(e) => setLoanOn(e.target.value)} required />
              </label>
              <label>
                Return Date
                <input
                  type="date"
                  value={returnOn}
                  onChange={(e) => setReturnOn(e.target.value)}
                  required
                />
              </label>
            </div>
            <label>
              Other comments
              <textarea name="comments" maxLength={500} rows={3} />
            </label>
            <button type="submit" disabled={busy || titles.length === 0}>
              Submit
            </button>
          </form>
        </FamilyModal>
      ) : null}
    </>
  );
}

export function LeaveForm({ studentId, canRequest }: { studentId: string; canRequest: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!canRequest) {
    return <p className="ms-about-empty">Leave-out is only for students with a hostel assignment.</p>;
  }
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const res = await browserApi(`/portal/children/${studentId}/leave`, {
      method: 'POST',
      body: JSON.stringify({
        startsOn: String(fd.get('startsOn') ?? ''),
        endsOn: String(fd.get('endsOn') ?? ''),
        reason: String(fd.get('reason') ?? ''),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not request leave.');
      return;
    }
    window.location.reload();
  }
  return (
    <form className="ms-child-form" onSubmit={(e) => void onSubmit(e)}>
      {error ? <p className="ms-child-form-err">{error}</p> : null}
      <label>
        From
        <input name="startsOn" type="date" required />
      </label>
      <label>
        Until
        <input name="endsOn" type="date" required />
      </label>
      <input name="reason" required minLength={2} maxLength={500} placeholder="Reason" />
      <button type="submit" disabled={busy}>
        Request leave-out
      </button>
    </form>
  );
}

export function HomeworkSubmit({ studentId, taskId }: { studentId: string; taskId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onClick() {
    setError(null);
    setBusy(true);
    const res = await browserApi(`/portal/children/${studentId}/homework/${taskId}/submit`, {
      method: 'POST',
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not mark submitted.');
      return;
    }
    window.location.reload();
  }
  return (
    <span>
      <button type="button" className="ms-child-mini" disabled={busy} onClick={() => void onClick()}>
        Mark submitted
      </button>
      {error ? <span className="ms-child-form-err"> {error}</span> : null}
    </span>
  );
}

export function PaystackFeePayButton({
  studentId,
  invoiceId,
  outstandingKobo,
}: {
  studentId: string;
  invoiceId: string;
  outstandingKobo: number;
}) {
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (outstandingKobo <= 0) return null;
  async function pay() {
    setBusy(true);
    setError(null);
    const res = await browserApi(`/portal/children/${studentId}/fee-checkout`, {
      method: 'POST',
      body: JSON.stringify({ invoiceId }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      message?: string;
      checkout?: { authorizationUrl?: string; reference?: string };
    };
    setBusy(false);
    if (!res.ok) {
      setError(body.message ?? 'Could not start Paystack checkout');
      return;
    }
    setUrl(body.checkout?.authorizationUrl ?? null);
  }
  return (
    <div>
      {error ? <p className="ms-child-form-err">{error}</p> : null}
      {url ? (
        <p className="ms-child-note">
          Lab checkout reference ready. Authorization URL is not a live Paystack page.
        </p>
      ) : (
        <button type="button" className="ms-child-mini" disabled={busy} onClick={() => void pay()}>
          {busy ? 'Starting…' : 'Pay with Paystack'}
        </button>
      )}
    </div>
  );
}

export function ParentPinCheckout({
  studentId,
  academicTermId,
}: {
  studentId: string;
  academicTermId: string | null;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!academicTermId) {
    return <p className="ms-child-note">PIN checkout needs a current term.</p>;
  }
  async function buy() {
    setBusy(true);
    setError(null);
    const res = await browserApi(`/portal/children/${studentId}/pin-checkout`, {
      method: 'POST',
      body: JSON.stringify({ academicTermId, quantity: 1 }),
    });
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    setBusy(false);
    if (!res.ok) {
      setError(body.message ?? 'Could not start PIN checkout');
      return;
    }
    window.location.reload();
  }
  return (
    <div>
      {error ? <p className="ms-child-form-err">{error}</p> : null}
      <button type="button" className="ms-child-mini" disabled={busy} onClick={() => void buy()}>
        {busy ? 'Starting…' : 'Buy result PIN (Paystack)'}
      </button>
    </div>
  );
}

export function ResultPinForm({ studentId }: { studentId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setResult(null);
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const res = await browserApi(`/portal/children/${studentId}/result-check`, {
      method: 'POST',
      body: JSON.stringify({ pinCode: String(fd.get('pinCode') ?? '') }),
    });
    setBusy(false);
    const body = (await res.json().catch(() => ({}))) as {
      message?: string;
      code?: string;
      reportCard?: { status?: string };
      usesRemaining?: number;
    };
    if (!res.ok) {
      setError(body.message ?? 'PIN or admission number is not valid for an issued result');
      return;
    }
    setResult(
      `Issued report loaded. Uses remaining: ${body.usesRemaining ?? '—'}. This is not a public checker.`,
    );
  }
  return (
    <form className="ms-child-form" onSubmit={(e) => void onSubmit(e)}>
      {error ? <p className="ms-child-form-err">{error}</p> : null}
      {result ? <p className="ms-child-note">{result}</p> : null}
      <input name="pinCode" required minLength={4} maxLength={32} placeholder="School-issued PIN" autoComplete="off" />
      <button type="submit" disabled={busy}>
        Check PIN for this child
      </button>
    </form>
  );
}

export function HomeworkPublishForm({
  classes,
}: {
  classes: Array<{ classGroupId: string; className: string }>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (classes.length === 0) {
    return <p className="ms-about-empty">Homework can be published only for an assigned class.</p>;
  }
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setOk(null);
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/portal/homework', {
      method: 'POST',
      body: JSON.stringify({
        classGroupId: String(fd.get('classGroupId') ?? ''),
        title: String(fd.get('title') ?? ''),
        body: String(fd.get('body') ?? '') || undefined,
        dueOn: String(fd.get('dueOn') ?? ''),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not publish homework.');
      return;
    }
    setOk('Homework is published for that class.');
    e.currentTarget.reset();
  }
  return (
    <form className="ms-child-form" onSubmit={(e) => void onSubmit(e)}>
      {error ? <p className="ms-child-form-err">{error}</p> : null}
      {ok ? <p className="ms-child-note">{ok}</p> : null}
      <select name="classGroupId" required>
        {classes.map((row) => (
          <option key={row.classGroupId} value={row.classGroupId}>
            {row.className}
          </option>
        ))}
      </select>
      <input name="title" required minLength={2} maxLength={160} placeholder="Title" />
      <textarea name="body" maxLength={4000} placeholder="Instructions (no answer keys)" rows={3} />
      <label>
        Due
        <input name="dueOn" type="date" required />
      </label>
      <button type="submit" disabled={busy}>
        Publish homework
      </button>
    </form>
  );
}

export function LibraryIssueForm() {
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setOk(null);
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/portal/library/loans', {
      method: 'POST',
      body: JSON.stringify({
        title: String(fd.get('title') ?? ''),
        author: String(fd.get('author') ?? '') || undefined,
        accession: String(fd.get('accession') ?? ''),
        studentId: String(fd.get('studentId') ?? ''),
        dueOn: String(fd.get('dueOn') ?? ''),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not issue loan.');
      return;
    }
    setOk('Loan recorded. Families see it on the linked child page.');
    e.currentTarget.reset();
  }
  return (
    <form className="ms-child-form" onSubmit={(e) => void onSubmit(e)}>
      {error ? <p className="ms-child-form-err">{error}</p> : null}
      {ok ? <p className="ms-child-note">{ok}</p> : null}
      <input name="title" required maxLength={200} placeholder="Title" />
      <input name="author" maxLength={160} placeholder="Author (optional)" />
      <input name="accession" required maxLength={40} placeholder="Accession" />
      <input name="studentId" required placeholder="Student id (UUID)" />
      <label>
        Due
        <input name="dueOn" type="date" required />
      </label>
      <button type="submit" disabled={busy}>
        Issue loan
      </button>
    </form>
  );
}

export function RemovePickup({ studentId, pickupId }: { studentId: string; pickupId: string }) {
  const [busy, setBusy] = useState(false);
  async function onClick() {
    setBusy(true);
    await browserApi(`/portal/children/${studentId}/pickup/${pickupId}`, { method: 'DELETE' });
    window.location.reload();
  }
  return (
    <button type="button" className="ms-child-mini" disabled={busy} onClick={() => void onClick()}>
      Remove
    </button>
  );
}
