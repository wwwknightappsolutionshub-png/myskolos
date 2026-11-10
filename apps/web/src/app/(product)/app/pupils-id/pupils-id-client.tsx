'use client';

import { FormEvent, useEffect, useId, useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { PupilsIdQr } from './pupils-id-qr';

type Year = { id: string; name: string; isCurrent?: boolean };
type Klass = { id: string; name: string; academicYearId: string };
type Row = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  dateOfBirth: string;
  classGroupId: string;
  className: string;
  academicYearId: string;
  photoDocumentId: string | null;
  cardIssued: boolean;
  cardId: string | null;
  cardNumber: string | null;
  qrToken: string | null;
  issuedAt: string | null;
};

type PrintContext = { schoolName: string; schoolPhone: string | null };
type PrinterMode = 'a4' | 'pvc';

const A4_SLOTS = 10;

function displayName(r: Row): string {
  const preferred = r.preferredName?.trim();
  if (preferred) return `${preferred} ${r.familyName}`.trim();
  return `${r.givenName} ${r.familyName}`.trim();
}

function initials(r: Row): string {
  return `${r.givenName.trim().charAt(0)}${r.familyName.trim().charAt(0)}`.toUpperCase() || '?';
}

function photoUrl(documentId: string | null): string | null {
  return documentId ? `/api/v1/documents/${documentId}/download` : null;
}

async function readApiError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; code?: string };
    if (body.message && body.code) return `${body.message} (${body.code})`;
    if (body.message) return body.message;
    if (body.code) return `${fallback} (${body.code})`;
  } catch {
    /* ignore */
  }
  return fallback;
}

function CardFace({
  row,
  schoolName,
  sessionName,
  qrUrl,
}: {
  row: Row;
  schoolName: string;
  sessionName: string;
  qrUrl: string | null;
}) {
  const photo = photoUrl(row.photoDocumentId);
  return (
    <article className="ms-pid-idcard ms-pid-idcard-front">
      <header className="ms-pid-idcard-band">{schoolName}</header>
      <div className="ms-pid-idcard-main">
        <div className="ms-pid-idcard-photo">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="" className="ms-pid-idcard-photo-img" />
          ) : (
            <span aria-hidden="true">{initials(row)}</span>
          )}
        </div>
        <div className="ms-pid-idcard-info">
          <p className="ms-pid-idcard-role">Student</p>
          <p className="ms-pid-idcard-name">{displayName(row)}</p>
          <p className="ms-pid-idcard-class">{row.className}</p>
          <p className="ms-pid-idcard-adm">Adm. no. {row.admissionNumber}</p>
        </div>
        <div className="ms-pid-idcard-qr">
          {qrUrl ? <PupilsIdQr value={qrUrl} size={72} title={`QR for ${displayName(row)}`} /> : null}
          <span>Scan to check</span>
        </div>
      </div>
      <footer className="ms-pid-idcard-valid">Valid for {sessionName} session</footer>
    </article>
  );
}

function CardBack({
  row,
  schoolName,
  schoolPhone,
}: {
  row: Row;
  schoolName: string;
  schoolPhone: string | null;
}) {
  return (
    <article className="ms-pid-idcard ms-pid-idcard-back">
      <p className="ms-pid-idcard-return">If found, please return to</p>
      <p className="ms-pid-idcard-school">{schoolName}</p>
      {schoolPhone ? <p className="ms-pid-idcard-tel">Tel: {schoolPhone}</p> : null}
      <p className="ms-pid-idcard-disclaimer">
        This card remains the property of the school and must be shown on request.
      </p>
      <div className="ms-pid-idcard-back-foot">
        <div className="ms-pid-idcard-sign">
          <span className="ms-pid-idcard-sign-line" />
          <span>Authorised signature</span>
        </div>
        <p className="ms-pid-idcard-no">Card no. {row.cardNumber ?? '—'}</p>
      </div>
    </article>
  );
}

export function PupilsIdClient({
  canEdit,
  years,
  classes,
  initialYearId,
  initial,
  initialPrintContext,
}: {
  canEdit: boolean;
  years: Year[];
  classes: Klass[];
  initialYearId: string;
  initial: { rows: Row[]; total: number };
  initialPrintContext: PrintContext;
}) {
  const uid = useId();
  const [sessionId, setSessionId] = useState(initialYearId);
  const [classId, setClassId] = useState('');
  const [nameQ, setNameQ] = useState('');
  const [items, setItems] = useState(initial.rows);
  const [listTotal, setListTotal] = useState(initial.total);
  const [printContext, setPrintContext] = useState(initialPrintContext);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [printerMode, setPrinterMode] = useState<PrinterMode>('a4');
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const yearClasses = useMemo(
    () => classes.filter((c) => !sessionId || c.academicYearId === sessionId),
    [classes, sessionId],
  );

  const sessionName = years.find((y) => y.id === sessionId)?.name ?? 'Session';

  async function loadRoster(
    nextSession = sessionId,
    nextClass = classId,
    nextQ = nameQ,
  ) {
    if (!nextSession) {
      setItems([]);
      setListTotal(0);
      setSelected(new Set());
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('academicYearId', nextSession);
      params.set('limit', '100');
      if (nextClass) params.set('classGroupId', nextClass);
      if (nextQ.trim()) params.set('q', nextQ.trim());
      const res = await browserApi(`/pupils-id?${params}`, { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Unable to load pupils for ID cards.');
        return;
      }
      const data = (await res.json()) as {
        rows: Row[];
        total: number;
        printContext?: PrintContext;
      };
      setItems(data.rows);
      setListTotal(data.total);
      if (data.printContext) setPrintContext(data.printContext);
      setSelected(new Set());
    } finally {
      setBusy(false);
    }
  }

  async function applyFilters(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    await loadRoster();
  }

  function toggleAll(checked: boolean) {
    if (!checked) {
      setSelected(new Set());
      return;
    }
    setSelected(new Set(items.map((r) => r.studentId)));
  }

  function toggleOne(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  const selectedRows = useMemo(
    () => items.filter((r) => selected.has(r.studentId)),
    [items, selected],
  );

  const printableRows = useMemo(
    () => selectedRows.filter((r) => r.cardIssued && r.qrToken),
    [selectedRows],
  );

  function qrFor(row: Row): string | null {
    if (!row.qrToken || !origin) return null;
    return `${origin}/id/${encodeURIComponent(row.qrToken)}`;
  }

  function ensurePrintable(): boolean {
    if (selectedRows.length === 0) {
      setError('Select at least one pupil to print.');
      return false;
    }
    const missing = selectedRows.filter((r) => !r.cardIssued || !r.qrToken);
    if (missing.length > 0) {
      setError('Issue cards for the selected pupils before printing (QR credentials required).');
      return false;
    }
    setError(null);
    return true;
  }

  function previewCards() {
    if (!ensurePrintable()) return;
    document.getElementById(`${uid}-print-preview`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function printCards() {
    if (!ensurePrintable()) return;
    document.body.classList.add('ms-printing-pupils-id');
    const cleanup = () => {
      document.body.classList.remove('ms-printing-pupils-id');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => window.print(), 50);
  }

  async function issueCards() {
    if (!canEdit || !sessionId) return;
    if (selected.size === 0) {
      setError('Select at least one pupil to issue cards.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/pupils-id/issue', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          academicYearId: sessionId,
          studentIds: [...selected],
        }),
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Cards were not issued.'));
        return;
      }
      const data = (await res.json()) as { issued: number; alreadyIssued: number };
      setMessage(
        `Issued ${data.issued} card(s)` +
          (data.alreadyIssued ? ` · ${data.alreadyIssued} already issued` : '') +
          '.',
      );
      await loadRoster();
    } finally {
      setBusy(false);
    }
  }

  const allSelected = items.length > 0 && selected.size === items.length;

  const a4FrontPages = useMemo(() => {
    const pages: Row[][] = [];
    for (let i = 0; i < printableRows.length; i += A4_SLOTS) {
      pages.push(printableRows.slice(i, i + A4_SLOTS));
    }
    return pages;
  }, [printableRows]);

  return (
    <div className={`ms-pid ms-pid-mode-${printerMode}`}>
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <section className="ms-pid-panel" aria-labelledby={`${uid}-dir`}>
        <div className="ms-pid-panel-head">
          <div className="ms-pid-title-row">
            <h2 id={`${uid}-dir`}>Pupils ID</h2>
            <span className="ms-pid-count" aria-live="polite">
              {items.length}
              {listTotal !== items.length ? ` / ${listTotal}` : ''}
            </span>
          </div>
          <div className="ms-pid-head-actions ms-pid-no-print">
            <button
              type="button"
              className="ms-pid-btn-ghost"
              disabled={busy || selected.size === 0}
              onClick={printCards}
            >
              Print Card
            </button>
            {canEdit ? (
              <button
                type="button"
                className="ms-pid-btn-primary"
                disabled={busy || !sessionId || selected.size === 0}
                onClick={() => void issueCards()}
              >
                Issue Cards
              </button>
            ) : null}
          </div>
        </div>
        <p className="ms-pid-section-sub">
          Filter by session, class and name, then issue cards and print. Photos from the student
          profile are included automatically. Each card carries a unique QR for verification and
          form-teacher attendance clock-in/out.
        </p>

        <div className="ms-pid-command ms-pid-no-print">
          <form className="ms-pid-command-find" onSubmit={applyFilters}>
            <div className="ms-pid-find-field">
              <label className="ms-pid-sr" htmlFor={`${uid}-session`}>
                Session
              </label>
              <select
                id={`${uid}-session`}
                className="ms-input ms-pid-find-select"
                value={sessionId}
                onChange={(e) => {
                  const next = e.target.value;
                  setSessionId(next);
                  setClassId('');
                }}
              >
                <option value="">Select session</option>
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="ms-pid-find-field">
              <label className="ms-pid-sr" htmlFor={`${uid}-class`}>
                Student class
              </label>
              <select
                id={`${uid}-class`}
                className="ms-input ms-pid-find-select"
                value={classId}
                disabled={!sessionId}
                onChange={(e) => setClassId(e.target.value)}
              >
                <option value="">Any class</option>
                {yearClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="ms-pid-find-field">
              <label className="ms-pid-sr" htmlFor={`${uid}-name`}>
                Student name
              </label>
              <input
                id={`${uid}-name`}
                className="ms-input ms-pid-find-input"
                value={nameQ}
                onChange={(e) => setNameQ(e.target.value)}
                placeholder="Student name…"
                autoComplete="off"
                disabled={!sessionId}
              />
            </div>
            <button type="submit" className="ms-pid-btn-apply" disabled={busy || !sessionId}>
              Apply
            </button>
          </form>
        </div>

        <div className="ms-pid-printer ms-pid-no-print">
          <p className="ms-pid-printer-title">Printer</p>
          <label className="ms-pid-printer-option">
            <input
              type="radio"
              name={`${uid}-printer`}
              checked={printerMode === 'a4'}
              onChange={() => setPrinterMode('a4')}
            />
            <span>
              <strong>A4 paper or card sheets</strong> — ten cards a page with cut lines. Print
              double-sided, flipping on the long edge, then cut and laminate.
            </span>
          </label>
          <label className="ms-pid-printer-option">
            <input
              type="radio"
              name={`${uid}-printer`}
              checked={printerMode === 'pvc'}
              onChange={() => setPrinterMode('pvc')}
            />
            <span>
              <strong>PVC card printer</strong> — one card per page at bank-card size (85.6 × 54
              mm).
            </span>
          </label>
          <div className="ms-pid-printer-actions">
            <button
              type="button"
              className="ms-pid-btn-ghost"
              disabled={busy || selected.size === 0}
              onClick={previewCards}
            >
              Print preview
            </button>
            <button
              type="button"
              className="ms-pid-btn-primary"
              disabled={busy || selected.size === 0}
              onClick={printCards}
            >
              Print {selected.size || 0} card{selected.size === 1 ? '' : 's'}
            </button>
            <p className="ms-pid-printer-hint">
              In the print window, set margins to &lsquo;Default&rsquo; and turn on &lsquo;Background
              graphics&rsquo;.
            </p>
          </div>
        </div>

        <div className="ms-pid-table-wrap ms-pid-no-print">
          <table className="ms-pid-table">
            <thead>
              <tr>
                <th scope="col" className="ms-pid-check-col">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => toggleAll(e.target.checked)}
                    aria-label="Select all pupils"
                    disabled={items.length === 0 || busy}
                  />
                </th>
                <th scope="col">Admission #</th>
                <th scope="col">Student name</th>
                <th scope="col">Class</th>
                <th scope="col">Photo</th>
                <th scope="col">Card status</th>
              </tr>
            </thead>
            <tbody>
              {!sessionId ? (
                <tr className="ms-pid-empty-row">
                  <td colSpan={6}>
                    <div className="ms-pid-empty-board">
                      <p className="ms-pid-empty-title">Select a session</p>
                      <p className="ms-pid-empty-copy">
                        Choose the academic session first, then filter by class or student name.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr className="ms-pid-empty-row">
                  <td colSpan={6}>
                    <div className="ms-pid-empty-board">
                      <p className="ms-pid-empty-title">No enrolled pupils match</p>
                      <p className="ms-pid-empty-copy">
                        Adjust Student Class or Student Name, then Apply.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((r) => (
                  <tr key={r.studentId}>
                    <td className="ms-pid-check-col">
                      <input
                        type="checkbox"
                        checked={selected.has(r.studentId)}
                        onChange={(e) => toggleOne(r.studentId, e.target.checked)}
                        aria-label={`Select ${r.givenName} ${r.familyName}`}
                        disabled={busy}
                      />
                    </td>
                    <td className="ms-pid-num">{r.admissionNumber}</td>
                    <td>
                      <strong>
                        {r.givenName} {r.familyName}
                      </strong>
                    </td>
                    <td>
                      <span className="ms-pid-class">{r.className}</span>
                    </td>
                    <td>{r.photoDocumentId ? 'Yes' : '—'}</td>
                    <td>
                      <span
                        className={`ms-pid-pill ${r.cardIssued ? 'ms-pid-pill-issued' : 'ms-pid-pill-pending'}`}
                      >
                        {r.cardIssued ? r.cardNumber ?? 'Issued' : 'Not issued'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* On-page sheet preview (same surface used for print — not a modal). */}
        <div
          id={`${uid}-print-preview`}
          className="ms-pid-print-root"
          aria-live="polite"
          aria-label="ID card print preview"
        >
          {printableRows.length === 0 ? (
            <p className="ms-pid-preview-empty ms-pid-no-print">
              Select issued pupils above to preview the print sheet on this page.
            </p>
          ) : printerMode === 'pvc' ? (
            printableRows.map((row) => (
              <div key={row.studentId} className="ms-pid-pvc-page">
                <CardFace
                  row={row}
                  schoolName={printContext.schoolName}
                  sessionName={sessionName}
                  qrUrl={qrFor(row)}
                />
                <div className="ms-pid-pvc-break" />
                <CardBack
                  row={row}
                  schoolName={printContext.schoolName}
                  schoolPhone={printContext.schoolPhone}
                />
              </div>
            ))
          ) : (
            a4FrontPages.map((pageRows, pageIdx) => (
              <div key={`sheet-${pageIdx}`} className="ms-pid-a4-book">
                <div className="ms-pid-a4-sheet ms-pid-a4-fronts">
                  <p className="ms-pid-sheet-label">SHEET {pageIdx + 1} — FRONTS</p>
                  <div className="ms-pid-a4-grid">
                    {Array.from({ length: A4_SLOTS }, (_, slot) => {
                      const row = pageRows[slot];
                      return (
                        <div key={`f-${pageIdx}-${slot}`} className="ms-pid-a4-slot">
                          {row ? (
                            <CardFace
                              row={row}
                              schoolName={printContext.schoolName}
                              sessionName={sessionName}
                              qrUrl={qrFor(row)}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="ms-pid-a4-sheet ms-pid-a4-backs">
                  <p className="ms-pid-sheet-label">SHEET {pageIdx + 1} — BACKS</p>
                  <div className="ms-pid-a4-grid ms-pid-a4-grid-backs">
                    {Array.from({ length: A4_SLOTS }, (_, slot) => {
                      // Mirror columns for long-edge duplex: left↔right swap within each row.
                      const col = slot % 2;
                      const rowIdx = Math.floor(slot / 2);
                      const mirrored = rowIdx * 2 + (1 - col);
                      const row = pageRows[mirrored];
                      return (
                        <div key={`b-${pageIdx}-${slot}`} className="ms-pid-a4-slot">
                          {row ? (
                            <CardBack
                              row={row}
                              schoolName={printContext.schoolName}
                              schoolPhone={printContext.schoolPhone}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {!canEdit ? (
        <div className="ms-pid-no-print">
          <Alert>Only school administrators can issue pupil ID cards.</Alert>
        </div>
      ) : null}
    </div>
  );
}
