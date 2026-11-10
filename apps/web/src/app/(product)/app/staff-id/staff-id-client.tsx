'use client';

import { FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi, browserCsrfToken } from '@/lib/browser-api';
import { PupilsIdQr } from '../pupils-id/pupils-id-qr';

type Year = { id: string; name: string; isCurrent?: boolean };
type Row = {
  staffId: string;
  staffNumber: string;
  givenName: string;
  familyName: string;
  roleLabel: string;
  jobTitle: string | null;
  photoDocumentId: string | null;
  academicYearId: string;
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
          <p className="ms-pid-idcard-role">{row.roleLabel}</p>
          <p className="ms-pid-idcard-name">{displayName(row)}</p>
          <p className="ms-pid-idcard-adm">Staff no. {row.staffNumber}</p>
        </div>
        <div className="ms-pid-idcard-qr">
          {qrUrl ? <PupilsIdQr value={qrUrl} size={72} title={`QR for ${displayName(row)}`} /> : null}
          <span>Scan to clock</span>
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
        This staff card remains the property of the school and must be shown on request. It is valid
        only for the printed academic session.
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

function IssueIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="3" y="2" width="10" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M6 6h4M6 8.5h4M6 11h2.5" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function PrintIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 5V3h8v2" stroke="currentColor" strokeWidth="1.3" />
      <rect x="3" y="7" width="10" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5 10h6" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export function StaffIdClient({
  canEdit,
  years,
  initialYearId,
  initial,
  initialPrintContext,
}: {
  canEdit: boolean;
  years: Year[];
  initialYearId: string;
  initial: { rows: Row[]; total: number };
  initialPrintContext: PrintContext;
}) {
  const uid = useId();
  const photoPickers = useRef<Record<string, HTMLInputElement | null>>({});
  const [sessionId, setSessionId] = useState(initialYearId);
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

  const sessionName = years.find((y) => y.id === sessionId)?.name ?? 'Session';

  async function loadRoster(nextSession = sessionId, nextQ = nameQ) {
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
      if (nextQ.trim()) params.set('q', nextQ.trim());
      const res = await browserApi(`/staff-id?${params}`, { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Unable to load staff for ID cards.');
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
    setSelected(new Set(items.map((r) => r.staffId)));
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
    () => items.filter((r) => selected.has(r.staffId)),
    [items, selected],
  );
  const printableRows = useMemo(
    () => selectedRows.filter((r) => r.cardIssued && r.qrToken),
    [selectedRows],
  );

  function qrFor(row: Row): string | null {
    if (!row.qrToken || !origin) return null;
    return `${origin}/sid/${encodeURIComponent(row.qrToken)}`;
  }

  function ensurePrintable(): boolean {
    if (selectedRows.length === 0) {
      setError('Select at least one staff member to print.');
      return false;
    }
    const missing = selectedRows.filter((r) => !r.cardIssued || !r.qrToken);
    if (missing.length > 0) {
      setError('Issue cards for the selected staff before printing (QR credentials required).');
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
      setError('Select at least one staff member to issue cards.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/staff-id/issue', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          academicYearId: sessionId,
          staffIds: [...selected],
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

  async function onPhotoSelected(staffId: string, file: File | null) {
    if (!file || !canEdit) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose a JPEG or PNG image for the staff photo.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const body = new FormData();
      body.append('file', file);
      body.append('title', `Staff photo ${staffId.slice(0, 8)}`);
      body.append('category', 'staff');
      body.append('ownerType', 'staff');
      body.append('ownerId', staffId);
      const token = await browserCsrfToken();
      const uploaded = await fetch('/api/v1/documents', {
        method: 'POST',
        body,
        credentials: 'include',
        headers: { 'x-csrf-token': token },
      });
      if (!uploaded.ok) {
        setError('Photo upload failed.');
        return;
      }
      const data = (await uploaded.json()) as { document?: { id?: string } };
      const documentId = data.document?.id;
      if (!documentId) {
        setError('Upload succeeded but no document id was returned.');
        return;
      }
      const linked = await browserApi('/staff-id/photo', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ staffId, documentId }),
      });
      if (!linked.ok) {
        setError('Photo uploaded but could not be linked.');
        return;
      }
      setMessage('Photo saved');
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
            <h2 id={`${uid}-dir`}>Staff ID cards</h2>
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
              onClick={previewCards}
            >
              Print preview
            </button>
            <button
              type="button"
              className="ms-pid-btn-ghost"
              disabled={busy || selected.size === 0}
              onClick={printCards}
            >
              <PrintIcon />
              <span style={{ marginLeft: 6 }}>Print cards</span>
            </button>
            {canEdit ? (
              <button
                type="button"
                className="ms-pid-btn-primary"
                disabled={busy || !sessionId || selected.size === 0}
                onClick={() => void issueCards()}
              >
                <IssueIcon />
                <span style={{ marginLeft: 6 }}>Issue cards</span>
              </button>
            ) : null}
          </div>
        </div>
        <p className="ms-pid-section-sub">
          Cards are valid only for the selected academic session. Issue, then print. Scan the QR to
          clock in or out. Open a name to view the staff bio.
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
                onChange={(e) => setSessionId(e.target.value)}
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
              <label className="ms-pid-sr" htmlFor={`${uid}-name`}>
                Staff name
              </label>
              <input
                id={`${uid}-name`}
                className="ms-input ms-pid-find-input"
                value={nameQ}
                onChange={(e) => setNameQ(e.target.value)}
                placeholder="Staff name or number…"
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
              <strong>A4 paper or card sheets</strong> — ten cards a page with cut lines.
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
              <strong>PVC card printer</strong> — one card per page at bank-card size.
            </span>
          </label>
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
                    aria-label="Select all staff"
                    disabled={items.length === 0 || busy}
                  />
                </th>
                <th scope="col">Name</th>
                <th scope="col">Staff no.</th>
                <th scope="col">Role</th>
                <th scope="col">Photo</th>
                <th scope="col">Unique card number</th>
              </tr>
            </thead>
            <tbody>
              {!sessionId ? (
                <tr className="ms-pid-empty-row">
                  <td colSpan={6}>
                    <div className="ms-pid-empty-board">
                      <p className="ms-pid-empty-title">Select a session</p>
                      <p className="ms-pid-empty-copy">
                        Choose the academic session. Cards issued here are valid for that year only.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr className="ms-pid-empty-row">
                  <td colSpan={6}>
                    <div className="ms-pid-empty-board">
                      <p className="ms-pid-empty-title">No active staff match</p>
                      <p className="ms-pid-empty-copy">Adjust the name filter, then Apply.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((r) => (
                  <tr key={r.staffId}>
                    <td className="ms-pid-check-col">
                      <input
                        type="checkbox"
                        checked={selected.has(r.staffId)}
                        onChange={(e) => toggleOne(r.staffId, e.target.checked)}
                        aria-label={`Select ${displayName(r)}`}
                        disabled={busy}
                      />
                    </td>
                    <td>
                      <Link className="ms-led-title-link" href={`/app/staff/${r.staffId}`}>
                        {displayName(r)}
                      </Link>
                    </td>
                    <td className="ms-pid-num">{r.staffNumber}</td>
                    <td>{r.roleLabel}</td>
                    <td>
                      {r.photoDocumentId ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={photoUrl(r.photoDocumentId) ?? ''}
                          alt=""
                          className="ms-sid-photo"
                        />
                      ) : (
                        <>
                          <input
                            ref={(el) => {
                              photoPickers.current[r.staffId] = el;
                            }}
                            type="file"
                            accept="image/jpeg,image/png"
                            className="ms-pid-sr"
                            aria-label={`Add photo for ${displayName(r)}`}
                            onChange={(e) =>
                              void onPhotoSelected(r.staffId, e.target.files?.[0] ?? null)
                            }
                          />
                          <button
                            type="button"
                            className="ms-led-title-link"
                            style={{
                              background: 'none',
                              border: 0,
                              padding: 0,
                              font: 'inherit',
                              cursor: 'pointer',
                            }}
                            onClick={() => photoPickers.current[r.staffId]?.click()}
                            disabled={busy || !canEdit}
                          >
                            Add photo
                          </button>
                        </>
                      )}
                    </td>
                    <td>
                      <span
                        className={`ms-pid-pill ${r.cardIssued ? 'ms-sid-pill-issued' : 'ms-pid-pill-pending'}`}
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

        <div
          id={`${uid}-print-preview`}
          className="ms-pid-print-root"
          aria-live="polite"
          aria-label="ID card print preview"
        >
          {printableRows.length === 0 ? (
            <p className="ms-pid-preview-empty ms-pid-no-print">
              Select issued staff above to preview the print sheet.
            </p>
          ) : printerMode === 'pvc' ? (
            printableRows.map((row) => (
              <div key={row.staffId} className="ms-pid-pvc-page">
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
    </div>
  );
}
