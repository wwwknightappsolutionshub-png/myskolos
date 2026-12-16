'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi, browserCsrfToken } from '@/lib/browser-api';

type Student = {
  id: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  status: string;
  dateOfBirth: string;
  gender: string | null;
  contactEmail: string | null;
  addressLine: string | null;
  customFields: Record<string, string>;
  photoDocumentId: string | null;
  classGroupId: string | null;
  className: string | null;
  enrolledOn: string | null;
};
type Year = { id: string; name: string };
type Klass = { id: string; name: string; academicYearId: string };
type CustomRow = { id: string; key: string; value: string };
type SortMode = 'name' | 'admission' | 'enrolled';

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

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i]!;
    const next = src[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') inQuotes = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      row.push(cell.trim());
      cell = '';
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function splitGuardianName(full: string): { givenName: string; familyName: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { givenName: '', familyName: '' };
  if (parts.length === 1) return { givenName: parts[0]!, familyName: 'Guardian' };
  return { givenName: parts[0]!, familyName: parts.slice(1).join(' ') };
}

export function StudentsClient({
  canEdit,
  years,
  classes,
  campuses = [],
  grades = [],
  arms = [],
  initial,
}: {
  canEdit: boolean;
  years: Year[];
  classes: Klass[];
  campuses?: Array<{ id: string; name: string }>;
  grades?: Array<{ id: string; displayName: string }>;
  arms?: Array<{ id: string; name: string; classGroupId: string }>;
  initial: { students: Student[]; total: number };
}) {
  const router = useRouter();
  const uid = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const importCloseRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState(initial.students);
  const [listTotal, setListTotal] = useState(initial.total);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [q, setQ] = useState('');
  const [filterGiven, setFilterGiven] = useState('');
  const [filterFamily, setFilterFamily] = useState('');
  const [filterAdmission, setFilterAdmission] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterGradeId, setFilterGradeId] = useState('');
  const [filterArmId, setFilterArmId] = useState('');
  const [filterCampusId, setFilterCampusId] = useState('');
  const [page, setPage] = useState(0);
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [filterEnrolledFrom, setFilterEnrolledFrom] = useState('');
  const [filterEnrolledTo, setFilterEnrolledTo] = useState('');
  const [sort, setSort] = useState<SortMode>('name');

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<string[][]>([]);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [printStamp, setPrintStamp] = useState('');

  const [yearId, setYearId] = useState(years[0]?.id ?? '');
  const [classId, setClassId] = useState(
    classes.find((c) => c.academicYearId === (years[0]?.id ?? ''))?.id ?? classes[0]?.id ?? '',
  );
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('unspecified');
  const [email, setEmail] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [address, setAddress] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [customRows, setCustomRows] = useState<CustomRow[]>([
    { id: 'cf-1', key: '', value: '' },
  ]);

  const yearClasses = classes.filter((c) => !yearId || c.academicYearId === yearId);

  const filtered = useMemo(() => {
    const g = filterGiven.trim().toLowerCase();
    const f = filterFamily.trim().toLowerCase();
    const a = filterAdmission.trim().toLowerCase();
    return items.filter((s) => {
      if (g && !s.givenName.toLowerCase().includes(g)) return false;
      if (f && !s.familyName.toLowerCase().includes(f)) return false;
      if (a && !s.admissionNumber.toLowerCase().includes(a)) return false;
      if (filterClassId && s.classGroupId !== filterClassId) return false;
      if (filterEnrolledFrom && (!s.enrolledOn || s.enrolledOn < filterEnrolledFrom)) return false;
      if (filterEnrolledTo && (!s.enrolledOn || s.enrolledOn > filterEnrolledTo)) return false;
      return true;
    });
  }, [
    items,
    filterGiven,
    filterFamily,
    filterAdmission,
    filterClassId,
    filterEnrolledFrom,
    filterEnrolledTo,
  ]);

  useEffect(() => {
    if (!createOpen && !importOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (createOpen) closeRef.current?.focus();
    if (importOpen) importCloseRef.current?.focus();
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') {
        setCreateOpen(false);
        setImportOpen(false);
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [createOpen, importOpen]);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  async function loadList(
    nextSort: SortMode = sort,
    nextClass = filterClassId,
    nextQ = q,
    nextPage = page,
  ) {
    const params = new URLSearchParams();
    if (nextQ.trim()) params.set('q', nextQ.trim());
    if (nextClass) params.set('classGroupId', nextClass);
    if (filterStatus) params.set('status', filterStatus);
    if (filterGradeId) params.set('gradeLevelId', filterGradeId);
    if (filterArmId) params.set('classArmId', filterArmId);
    if (filterCampusId) params.set('campusId', filterCampusId);
    params.set('sort', nextSort);
    params.set('limit', '25');
    params.set('offset', String(nextPage * 25));
    const res = await browserApi(`/students?${params}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Unable to load students.');
      return;
    }
    const data = (await res.json()) as { students: Student[]; total: number };
    setItems(data.students);
    setListTotal(data.total);
  }

  async function search(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPage(0);
    await loadList(sort, filterClassId, q, 0);
  }

  function resetCreateForm() {
    setGivenName('');
    setFamilyName('');
    setAdmissionNumber('');
    setDob('');
    setGender('unspecified');
    setEmail('');
    setGuardianName('');
    setAddress('');
    setPhotoFile(null);
    setCustomRows([{ id: 'cf-1', key: '', value: '' }]);
    setYearId(years[0]?.id ?? '');
    const nextClass =
      classes.find((c) => c.academicYearId === (years[0]?.id ?? ''))?.id ?? classes[0]?.id ?? '';
    setClassId(nextClass);
  }

  function customFieldsPayload(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const row of customRows) {
      const key = row.key.trim();
      if (!key) continue;
      out[key.slice(0, 40)] = row.value.trim().slice(0, 200);
    }
    return out;
  }

  async function uploadPhoto(studentId: string, file: File): Promise<string | null> {
    const body = new FormData();
    body.append('file', file);
    body.append('title', `Student photo ${studentId.slice(0, 8)}`);
    body.append('purpose', 'enrolment_photo');
    body.append('category', 'student');
    body.append('ownerType', 'student');
    body.append('ownerId', studentId);
    const token = await browserCsrfToken();
    const res = await fetch('/api/v1/documents', {
      method: 'POST',
      body,
      credentials: 'include',
      headers: { 'x-csrf-token': token },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { document?: { id?: string } };
    return data.document?.id ?? null;
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const g = splitGuardianName(guardianName);
      const res = await browserApi('/students', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          academicYearId: yearId,
          classGroupId: classId,
          givenName,
          familyName,
          ...(admissionNumber.trim() ? { admissionNumber: admissionNumber.trim() } : {}),
          dateOfBirth: dob,
          gender: gender || 'unspecified',
          ...(email.trim() ? { contactEmail: email.trim() } : {}),
          ...(address.trim() ? { addressLine: address.trim() } : {}),
          customFields: customFieldsPayload(),
          guardian: {
            givenName: g.givenName,
            familyName: g.familyName,
            relationship: 'guardian',
          },
        }),
      });
      if (!res.ok) {
        setError('Student was not created.');
        return;
      }
      const data = (await res.json()) as { student: Student };
      let note = `Student ${data.student.admissionNumber} created.`;
      if (photoFile) {
        const docId = await uploadPhoto(data.student.id, photoFile);
        if (docId) {
          await browserApi(`/students/${data.student.id}`, {
            method: 'PATCH',
            csrf: true,
            body: JSON.stringify({ photoDocumentId: docId }),
          });
          note += ' Photo uploaded for private document review.';
        } else {
          note += ' Photo upload did not complete (student record was still saved).';
        }
      }
      setMessage(note);
      setCreateOpen(false);
      resetCreateForm();
      await loadList(sort, filterClassId, q);
      router.refresh();
    } catch {
      setError('Student was not created.');
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const header = [
      'admissionNumber',
      'givenName',
      'familyName',
      'dateOfBirth',
      'gender',
      'contactEmail',
      'addressLine',
      'className',
      'enrolledOn',
      'status',
    ];
    const lines = [header.join(',')];
    for (const s of filtered) {
      lines.push(
        [
          s.admissionNumber,
          s.givenName,
          s.familyName,
          s.dateOfBirth,
          s.gender ?? '',
          s.contactEmail ?? '',
          s.addressLine ?? '',
          s.className ?? '',
          s.enrolledOn ?? '',
          s.status,
        ]
          .map((v) => csvEscape(String(v)))
          .join(','),
      );
    }
    downloadText(
      `myskolos-students-${new Date().toISOString().slice(0, 10)}.csv`,
      `${lines.join('\n')}\n`,
    );
    setMessage(`Exported ${filtered.length} student row(s).`);
  }

  function downloadImportTemplate() {
    const sampleYear = years[0]?.name ?? '2026/2027';
    const sampleClass = yearClasses[0]?.name ?? 'JSS 1';
    downloadText(
      'myskolos-students-import-template.csv',
      [
        'academicYearName,className,givenName,familyName,dateOfBirth,gender,contactEmail,addressLine,guardianName',
        `${csvEscape(sampleYear)},${csvEscape(sampleClass)},Amara,Okonkwo,2015-04-12,female,,,"Chidi Okonkwo"`,
      ].join('\n') + '\n',
    );
  }

  function onImportFile(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rows = parseCsv(String(reader.result ?? ''));
      if (rows.length < 2) {
        setImportErrors(['CSV needs a header and at least one data row.']);
        setImportPreview([]);
        return;
      }
      setImportErrors([]);
      setImportPreview(rows.slice(0, 21));
    };
    reader.readAsText(file);
  }

  async function runImport() {
    if (!canEdit || importPreview.length < 2) return;
    const header = importPreview[0]!.map((h) => h.trim());
    const idx = (name: string) => header.indexOf(name);
    const required = [
      'academicYearName',
      'className',
      'givenName',
      'familyName',
      'dateOfBirth',
      'guardianName',
    ];
    const missing = required.filter((h) => idx(h) < 0);
    if (missing.length) {
      setImportErrors([`Missing columns: ${missing.join(', ')}`]);
      return;
    }
    const dataRows = importPreview.slice(1);
    if (dataRows.length > 50) {
      setImportErrors(['Import limited to 50 rows per file.']);
      return;
    }
    setBusy(true);
    setError(null);
    let ok = 0;
    const failures: string[] = [];
    for (let i = 0; i < dataRows.length; i += 1) {
      const row = dataRows[i]!;
      const year = years.find(
        (y) => y.name.toLowerCase() === (row[idx('academicYearName')] ?? '').toLowerCase(),
      );
      const klass = classes.find(
        (c) =>
          c.name.toLowerCase() === (row[idx('className')] ?? '').toLowerCase() &&
          (!year || c.academicYearId === year.id),
      );
      if (!year || !klass) {
        failures.push(`Row ${i + 2}: unknown year/class.`);
        continue;
      }
      const g = splitGuardianName(row[idx('guardianName')] ?? '');
      try {
        const res = await browserApi('/students', {
          method: 'POST',
          csrf: true,
          body: JSON.stringify({
            academicYearId: year.id,
            classGroupId: klass.id,
            givenName: row[idx('givenName')] ?? '',
            familyName: row[idx('familyName')] ?? '',
            dateOfBirth: row[idx('dateOfBirth')] ?? '',
            ...(idx('gender') >= 0 && row[idx('gender')]
              ? { gender: row[idx('gender')]!.toLowerCase() }
              : {}),
            ...(idx('contactEmail') >= 0 && row[idx('contactEmail')]
              ? { contactEmail: row[idx('contactEmail')] }
              : {}),
            ...(idx('addressLine') >= 0 && row[idx('addressLine')]
              ? { addressLine: row[idx('addressLine')] }
              : {}),
            guardian: {
              givenName: g.givenName,
              familyName: g.familyName,
              relationship: 'guardian',
            },
          }),
        });
        if (!res.ok) {
          failures.push(`Row ${i + 2}: create failed (${res.status}).`);
          continue;
        }
        ok += 1;
      } catch {
        failures.push(`Row ${i + 2}: network error.`);
      }
    }
    setBusy(false);
    setImportErrors(failures);
    if (ok > 0) {
      setMessage(`Imported ${ok} student(s).`);
      await loadList(sort, filterClassId, '');
      router.refresh();
    }
    if (failures.length === 0) {
      setImportOpen(false);
      setImportPreview([]);
    }
  }

  function printDirectory() {
    setPrintStamp(new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC');
    window.setTimeout(() => window.print(), 0);
  }

  return (
    <div className="ms-stu">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <section className="ms-stu-panel" aria-labelledby={`${uid}-dir`}>
        <div className="ms-stu-panel-head">
          <div className="ms-stu-title-row">
            <h2 id={`${uid}-dir`}>Students</h2>
            <span className="ms-stu-count" aria-live="polite">
              {filtered.length}
              {listTotal !== items.length ? ` / ${listTotal}` : ''}
            </span>
          </div>
          {canEdit ? (
            <div className="ms-stu-title-actions ms-stu-no-print">
              <Link href="/app/students/enrol" className="ms-stu-btn-secondary">
                Enrolment wizard
              </Link>
              <button
                type="button"
                className="ms-stu-btn-primary"
                disabled={busy || years.length === 0 || classes.length === 0}
                onClick={() => {
                  resetCreateForm();
                  setCreateOpen(true);
                }}
              >
                + Add new
              </button>
            </div>
          ) : null}
        </div>

        <div className="ms-stu-command ms-stu-no-print">
          <form className="ms-stu-command-find" onSubmit={search}>
            <div className="ms-stu-find-field">
              <label className="ms-stu-sr" htmlFor={`${uid}-q`}>
                Search admission number or name
              </label>
              <input
                id={`${uid}-q`}
                className="ms-input ms-stu-find-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search admission # or name…"
                autoComplete="off"
              />
            </div>
            <div className="ms-stu-find-field ms-stu-find-sort">
              <label className="ms-stu-sr" htmlFor={`${uid}-sort`}>
                Sort directory
              </label>
              <SelectMenu id={`${uid}-sort`} className="ms-input ms-stu-find-select" value={sort} onChange={(v) => {
                  const next = v as SortMode;
                  setSort(next);
                  void loadList(next, filterClassId, q);
                }} options={[{ value: "name", label: "A–Z name" }, { value: "admission", label: "Admission #" }, { value: "enrolled", label: "Date admitted" }]} />
            </div>
            <label className="ms-stu-find-field" htmlFor={`${uid}-status`}>
              Status
              <SelectMenu id={`${uid}-status`} className="ms-input" value={filterStatus} onChange={setFilterStatus} options={[{ value: "", label: "Any status" }, { value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "withdrawn", label: "Withdrawn" }, { value: "graduated", label: "Graduated" }, { value: "transferred", label: "Transferred" }]} />
            </label>
            <label className="ms-stu-find-field" htmlFor={`${uid}-grade`}>
              Level
              <SelectMenu id={`${uid}-grade`} className="ms-input" value={filterGradeId} onChange={setFilterGradeId} options={[{ value: "", label: "Any level" }, ...grades.map((grade) => ({ value: String(grade.id), label: grade.displayName }))]} />
            </label>
            <label className="ms-stu-find-field" htmlFor={`${uid}-arm`}>
              Form
              <SelectMenu id={`${uid}-arm`} className="ms-input" value={filterArmId} onChange={setFilterArmId} options={[{ value: "", label: "Any form" }, ...arms.map((arm) => ({ value: String(arm.id), label: arm.name }))]} />
            </label>
            <label className="ms-stu-find-field" htmlFor={`${uid}-campus`}>
              Campus
              <SelectMenu id={`${uid}-campus`} className="ms-input" value={filterCampusId} onChange={setFilterCampusId} options={[{ value: "", label: "Any campus" }, ...campuses.map((campus) => ({ value: String(campus.id), label: campus.name }))]} />
            </label>
            <button type="submit" className="ms-stu-btn-apply" disabled={busy}>
              Apply
            </button>
          </form>
          <div className="ms-stu-toolstrip" role="group" aria-label="Directory tools">
            {canEdit ? (
              <a className="ms-stu-tool" href="/app/imports">
                Bulk enrolment
              </a>
            ) : null}
            <button type="button" className="ms-stu-tool" disabled={busy} onClick={exportCsv}>
              Export
            </button>
            <button
              type="button"
              className="ms-stu-tool"
              disabled={busy}
              onClick={printDirectory}
            >
              Print
            </button>
          </div>
        </div>

        <div className="ms-stu-table-wrap">
          <table className="ms-stu-table">
            <thead>
              <tr>
                <th scope="col">Admission #</th>
                <th scope="col">First name</th>
                <th scope="col">Last name</th>
                <th scope="col">Class</th>
                <th scope="col">Gender</th>
                <th scope="col">Date of birth</th>
                <th scope="col">Admitted</th>
                <th scope="col">Status</th>
              </tr>
              <tr className="ms-stu-filter-row ms-stu-no-print">
                <th>
                  <input
                    className="ms-input ms-stu-col-filter"
                    value={filterAdmission}
                    onChange={(e) => setFilterAdmission(e.target.value)}
                    placeholder="Filter #"
                    aria-label="Filter by admission number"
                  />
                </th>
                <th>
                  <input
                    className="ms-input ms-stu-col-filter"
                    value={filterGiven}
                    onChange={(e) => setFilterGiven(e.target.value)}
                    placeholder="First name"
                    aria-label="Filter by first name"
                  />
                </th>
                <th>
                  <input
                    className="ms-input ms-stu-col-filter"
                    value={filterFamily}
                    onChange={(e) => setFilterFamily(e.target.value)}
                    placeholder="Last name"
                    aria-label="Filter by last name"
                  />
                </th>
                <th>
                  <SelectMenu className="ms-input ms-stu-col-filter" value={filterClassId} aria-label="Filter by class" onChange={(v) => {
                      const next = v;
                      setFilterClassId(next);
                      void loadList(sort, next, q);
                    }} options={[{ value: "", label: "Any class" }, ...classes.map((c) => ({ value: String(c.id), label: c.name }))]} />
                </th>
                <th />
                <th />
                <th>
                  <div className="ms-stu-date-filters">
                    <input
                      className="ms-input ms-stu-col-filter"
                      type="date"
                      value={filterEnrolledFrom}
                      onChange={(e) => setFilterEnrolledFrom(e.target.value)}
                      aria-label="Admitted from"
                    />
                    <input
                      className="ms-input ms-stu-col-filter"
                      type="date"
                      value={filterEnrolledTo}
                      onChange={(e) => setFilterEnrolledTo(e.target.value)}
                      aria-label="Admitted to"
                    />
                  </div>
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr className="ms-stu-empty-row">
                  <td colSpan={8}>
                    <div className="ms-stu-empty-board">
                      <p className="ms-stu-empty-title">
                        {items.length === 0 ? 'No students enrolled yet' : 'No matching students'}
                      </p>
                      <p className="ms-stu-empty-copy">
                        {items.length === 0
                          ? 'Import a CSV or add a student directly. Prefer converting an accepted application when one exists.'
                          : 'Adjust filters or search, then Apply.'}
                      </p>
                      {items.length === 0 && canEdit ? (
                        <button
                          type="button"
                          className="ms-stu-btn-primary"
                          disabled={busy || years.length === 0 || classes.length === 0}
                          onClick={() => {
                            resetCreateForm();
                            setCreateOpen(true);
                          }}
                        >
                          + Add new student
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr
                    key={s.id}
                    className={
                      s.status === 'withdrawn' ||
                      s.status === 'graduated' ||
                      s.status === 'inactive' ||
                      s.status === 'transferred'
                        ? 'ms-stu-row-muted'
                        : undefined
                    }
                  >
                    <td>
                      <a className="ms-stu-link" href={`/app/students/${s.id}`}>
                        {s.admissionNumber}
                      </a>
                    </td>
                    <td>
                      <strong>{s.givenName}</strong>
                    </td>
                    <td>{s.familyName}</td>
                    <td>
                      <span className="ms-stu-class">{s.className ?? '—'}</span>
                    </td>
                    <td>{s.gender ?? '—'}</td>
                    <td>{s.dateOfBirth}</td>
                    <td className="ms-stu-num">{s.enrolledOn ?? '—'}</td>
                    <td>
                      <span className={`ms-stu-pill ms-stu-pill-${s.status}`}>{s.status}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="ms-stu-toolstrip">
          <button
            type="button"
            className="ms-stu-tool"
            disabled={busy || page === 0}
            onClick={() => {
              const next = Math.max(0, page - 1);
              setPage(next);
              void loadList(sort, filterClassId, q, next);
            }}
          >
            Previous
          </button>
          <span>
            {listTotal === 0 ? '0' : `${page * 25 + 1}–${Math.min(listTotal, page * 25 + items.length)}`} of{' '}
            {listTotal}
          </span>
          <button
            type="button"
            className="ms-stu-tool"
            disabled={busy || (page + 1) * 25 >= listTotal}
            onClick={() => {
              const next = page + 1;
              setPage(next);
              void loadList(sort, filterClassId, q, next);
            }}
          >
            Next
          </button>
        </div>
        <p className="ms-stu-print-only">
          MySkolOS student directory
          {printStamp ? ` · printed ${printStamp}` : ''} · school-local data
        </p>
      </section>

      {!canEdit ? (
        <div className="ms-stu-no-print">
          <Alert>Only school administrators can create student records.</Alert>
        </div>
      ) : null}

      {canEdit && createOpen ? (
        <div className="ms-stu-modal-root ms-stu-no-print" role="presentation">
          <button
            type="button"
            className="ms-stu-modal-backdrop"
            aria-label="Close add student"
            onClick={() => setCreateOpen(false)}
          />
          <div
            className="ms-stu-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-create-title`}
          >
            <header className="ms-stu-modal-head">
              <div>
                <p className="ms-stu-modal-kicker">Direct enrolment</p>
                <h2 id={`${uid}-create-title`}>Add new student</h2>
                <p className="ms-stu-modal-sub">
                  Student details, the required guardian, and the class are saved together. The
                  later steps in the reference were not supplied, so they are not separate screens.
                  Medical notes stay on the clinic record.
                </p>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="ms-stu-modal-close"
                onClick={() => setCreateOpen(false)}
                disabled={busy}
              >
                Close
              </button>
            </header>
            <form className="ms-stu-modal-body" onSubmit={create}>
              <TextField
                id={`${uid}-adm`}
                label="Student admission #"
                value="Assigned automatically on save"
                onChange={() => undefined}
                disabled
                hint="Engineering default STU-{year}-NNNN (school-local)."
              />
              <div className="ms-stu-form-grid">
                <label className="ms-label" htmlFor={`${uid}-year`}>
                  Academic year
                </label>
                <label className="ms-label" htmlFor={`${uid}-class`}>
                  Class
                </label>
                <SelectMenu id={`${uid}-year`} className="ms-input" value={yearId} required disabled={busy} onChange={(v) => {
                    setYearId(v);
                    const next = classes.find((c) => c.academicYearId === v);
                    if (next) setClassId(next.id);
                  }} options={[...years.map((y) => ({ value: String(y.id), label: y.name }))]} />
                <SelectMenu id={`${uid}-class`} className="ms-input" value={classId} required disabled={busy} onChange={setClassId} options={[...yearClasses.map((c) => ({ value: String(c.id), label: c.name }))]} />
              </div>
              <TextField
                id={`${uid}-adm`}
                label="Admission number"
                value={admissionNumber}
                onChange={(e) => setAdmissionNumber(e.target.value)}
                disabled={busy}
                hint="Optional. Leave blank and the school allocates the next number. A duplicate number is refused."
                maxLength={40}
              />
              <div className="ms-stu-form-grid">
                <TextField
                  id={`${uid}-gn`}
                  label="First name"
                  value={givenName}
                  onChange={(e) => setGivenName(e.target.value)}
                  required
                  disabled={busy}
                  placeholder="Amara"
                  hint="Given name (1–80)."
                  maxLength={80}
                />
                <TextField
                  id={`${uid}-fn`}
                  label="Last name"
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  required
                  disabled={busy}
                  placeholder="Okonkwo"
                  hint="Family name (1–80)."
                  maxLength={80}
                />
              </div>
              <div className="ms-stu-form-grid">
                <TextField
                  id={`${uid}-dob`}
                  label="Date of birth"
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  required
                  disabled={busy}
                  hint="YYYY-MM-DD."
                />
                <div>
                  <label className="ms-label" htmlFor={`${uid}-gender`}>
                    Gender
                  </label>
                  <SelectMenu id={`${uid}-gender`} className="ms-input" value={gender} disabled={busy} onChange={setGender} options={[{ value: "unspecified", label: "Unspecified" }, { value: "female", label: "Female" }, { value: "male", label: "Male" }, { value: "other", label: "Other" }]} />
                </div>
              </div>
              <TextField
                id={`${uid}-email`}
                label="Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
                placeholder="student@example.ng"
                hint="Optional student contact email (not a login by itself)."
                maxLength={120}
              />
              <TextField
                id={`${uid}-guardian`}
                label="Guardian name"
                value={guardianName}
                onChange={(e) => setGuardianName(e.target.value)}
                required
                disabled={busy}
                placeholder="Chidi Okonkwo"
                hint="Full name; school-local link only (not portal access)."
                maxLength={160}
              />
              <TextField
                id={`${uid}-address`}
                label="Address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                disabled={busy}
                placeholder="Street, city"
                hint="Optional home address (max 240)."
                maxLength={240}
              />
              <div className="ms-stu-photo">
                <label className="ms-label" htmlFor={`${uid}-photo`}>
                  Photo
                </label>
                <div className="ms-stu-photo-row">
                  {photoPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photoPreview} alt="" className="ms-stu-photo-preview" />
                  ) : (
                    <div className="ms-stu-photo-placeholder" aria-hidden="true" />
                  )}
                  <div>
                    <input
                      ref={photoRef}
                      id={`${uid}-photo`}
                      type="file"
                      accept="image/jpeg,image/png"
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        if (file && file.size > 2 * 1024 * 1024) {
                          setError('Photo must be 2MB or smaller.');
                          e.target.value = '';
                          setPhotoFile(null);
                          return;
                        }
                        if (file && !['image/jpeg', 'image/png'].includes(file.type)) {
                          setError('Photo must be a JPG or PNG.');
                          e.target.value = '';
                          setPhotoFile(null);
                          return;
                        }
                        setPhotoFile(file);
                      }}
                    />
                    <p className="ms-stu-hint">
                      Optional JPG or PNG, 2MB maximum. Stored as a private school document after create.
                    </p>
                  </div>
                </div>
              </div>
              <fieldset className="ms-stu-custom">
                <legend>Custom fields</legend>
                {customRows.map((row) => (
                  <div key={row.id} className="ms-stu-form-grid">
                    <input
                      className="ms-input"
                      value={row.key}
                      disabled={busy}
                      placeholder="Field label"
                      aria-label="Custom field key"
                      onChange={(e) =>
                        setCustomRows((rows) =>
                          rows.map((r) =>
                            r.id === row.id ? { ...r, key: e.target.value } : r,
                          ),
                        )
                      }
                    />
                    <input
                      className="ms-input"
                      value={row.value}
                      disabled={busy}
                      placeholder="Value"
                      aria-label="Custom field value"
                      onChange={(e) =>
                        setCustomRows((rows) =>
                          rows.map((r) =>
                            r.id === row.id ? { ...r, value: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  </div>
                ))}
                <button
                  type="button"
                  className="ms-stu-btn-ghost"
                  disabled={busy || customRows.length >= 8}
                  onClick={() =>
                    setCustomRows((rows) => [
                      ...rows,
                      { id: `cf-${Date.now()}`, key: '', value: '' },
                    ])
                  }
                >
                  + Add custom field
                </button>
              </fieldset>
              <div className="ms-stu-modal-actions">
                <Button type="submit" disabled={busy || !yearId || !classId}>
                  Create student
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {canEdit && importOpen ? (
        <div className="ms-stu-modal-root ms-stu-no-print" role="presentation">
          <button
            type="button"
            className="ms-stu-modal-backdrop"
            aria-label="Close import"
            onClick={() => setImportOpen(false)}
          />
          <div
            className="ms-stu-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-import-title`}
          >
            <header className="ms-stu-modal-head">
              <div>
                <p className="ms-stu-modal-kicker">Import</p>
                <h2 id={`${uid}-import-title`}>Import students (CSV)</h2>
                <p className="ms-stu-modal-sub">
                  Creates students via the live API (max 50 rows). Year and class names must match
                  this school.
                </p>
              </div>
              <button
                ref={importCloseRef}
                type="button"
                className="ms-stu-modal-close"
                disabled={busy}
                onClick={() => setImportOpen(false)}
              >
                Close
              </button>
            </header>
            <div className="ms-stu-modal-body">
              <div className="ms-stu-modal-actions">
                <button
                  type="button"
                  className="ms-stu-btn-ghost"
                  onClick={downloadImportTemplate}
                  disabled={busy}
                >
                  Download template
                </button>
                <button
                  type="button"
                  className="ms-stu-btn-ghost"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                >
                  Choose CSV…
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,text/csv"
                  hidden
                  onChange={(e) => onImportFile(e.target.files?.[0] ?? null)}
                />
              </div>
              {importErrors.length > 0 ? (
                <Alert tone="error">{importErrors.slice(0, 8).join(' ')}</Alert>
              ) : null}
              {importPreview.length > 1 ? (
                <>
                  <div className="ms-stu-table-wrap">
                    <table className="ms-stu-table">
                      <thead>
                        <tr>
                          {importPreview[0]!.map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {importPreview.slice(1, 11).map((row, i) => (
                          <tr key={`imp-${i}`}>
                            {row.map((cell, j) => (
                              <td key={`${i}-${j}`}>{cell || '—'}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="ms-stu-modal-actions">
                    <Button type="button" disabled={busy} onClick={() => void runImport()}>
                      {busy ? 'Importing…' : 'Import rows'}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="ms-stu-empty-inline">Choose a CSV using the template headers.</p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
