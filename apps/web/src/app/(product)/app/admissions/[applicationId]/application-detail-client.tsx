'use client';

import { FormEvent, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi, browserCsrfToken } from '@/lib/browser-api';

type Application = {
  id: string;
  applicationNumber: string;
  academicYearId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  dateOfBirth: string;
  status: string;
  decisionReason: string | null;
  studentId: string | null;
  guardian: {
    givenName: string;
    familyName: string;
    email: string | null;
    phone: string | null;
  } | null;
  guardianRelationship: string | null;
};

type AdmissionDoc = {
  id: string;
  documentNumber: string;
  title: string;
  originalFilename: string;
  lifecycle: string;
  scanStatus: string;
  downloadable: boolean;
};

export function ApplicationDetailClient({
  canEdit,
  application,
  classes,
  initialDocuments,
}: {
  canEdit: boolean;
  application: Application;
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  initialDocuments: AdmissionDoc[];
}) {
  const [app, setApp] = useState(application);
  const [givenName, setGivenName] = useState(application.givenName);
  const [familyName, setFamilyName] = useState(application.familyName);
  const [classGroupId, setClassGroupId] = useState(classes[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [studentId, setStudentId] = useState(application.studentId);
  const [documents, setDocuments] = useState(initialDocuments);
  const [docFile, setDocFile] = useState<File | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/admissions/applications/${app.id}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ givenName, familyName }),
      });
      if (!res.ok) {
        setError('Application was not updated.');
        return;
      }
      const data = (await res.json()) as { application: Application };
      setApp(data.application);
      setMessage('Application updated.');
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: string) {
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/admissions/applications/${app.id}/decision`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) {
        setError('Decision was not recorded.');
        return;
      }
      const data = (await res.json()) as { application: Application };
      setApp(data.application);
      setMessage(`Decision recorded: ${data.application.status}.`);
    } finally {
      setBusy(false);
    }
  }

  async function enrol(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/admissions/applications/${app.id}/enrol`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ classGroupId }),
      });
      if (!res.ok) {
        setError('Enrolment was not completed. Check status, class and duplicates.');
        return;
      }
      const data = (await res.json()) as {
        application: Application;
        student: { id: string; admissionNumber: string };
      };
      setApp(data.application);
      setStudentId(data.student.id);
      setMessage(`Enrolled as ${data.student.admissionNumber}.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <section className="ms-card">
        <p>
          <strong>Status:</strong> {app.status}
        </p>
        <p>
          <strong>Date of birth:</strong> {app.dateOfBirth}
        </p>
        {app.guardian ? (
          <p>
            <strong>Guardian:</strong> {app.guardian.givenName} {app.guardian.familyName} (
            {app.guardianRelationship}) {app.guardian.email ?? ''}
          </p>
        ) : (
          <p>No guardian on this application.</p>
        )}
        {studentId ? (
          <p>
            Student record: <a href={`/app/students/${studentId}`}>Open student profile</a>
          </p>
        ) : null}
      </section>

      {canEdit && ['received', 'under_review'].includes(app.status) ? (
        <section className="ms-card" aria-labelledby="adm-edit">
          <h2 id="adm-edit" style={{ marginTop: 0, color: 'var(--ms-blue)' }}>
            Update applicant
          </h2>
          <form onSubmit={save}>
            <TextField
              id="det-gn"
              label="Given name"
              value={givenName}
              onChange={(e) => setGivenName(e.target.value)}
              required
              disabled={busy}
            />
            <TextField
              id="det-fn"
              label="Family name"
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
              required
              disabled={busy}
            />
            <Button type="submit" disabled={busy}>
              Save applicant
            </Button>
          </form>
        </section>
      ) : null}

      {canEdit ? (
        <section className="ms-card" aria-labelledby="adm-dec">
          <h2 id="adm-dec" style={{ marginTop: 0, color: 'var(--ms-blue)' }}>
            Admission decision
          </h2>
          <p style={{ color: 'var(--ms-muted)' }}>
            Status cannot be patched. Use these actions; enrolment is a separate command.
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button type="button" disabled={busy} onClick={() => void decide('review')}>
              Mark under review
            </Button>
            <Button type="button" disabled={busy} onClick={() => void decide('waitlist')}>
              Waitlist
            </Button>
            <Button type="button" disabled={busy} onClick={() => void decide('offer')}>
              Offer place
            </Button>
            <Button type="button" disabled={busy} onClick={() => void decide('accept')}>
              Record acceptance
            </Button>
            <Button type="button" disabled={busy} onClick={() => void decide('reject')}>
              Reject
            </Button>
            <Button type="button" disabled={busy} onClick={() => void decide('withdraw')}>
              Withdraw
            </Button>
          </div>
        </section>
      ) : (
        <Alert>Only school administrators can record decisions.</Alert>
      )}

      {canEdit ? (
        <section className="ms-card" aria-labelledby="adm-docs">
          <h2 id="adm-docs" style={{ marginTop: 0, color: 'var(--ms-blue)' }}>
            Application documents
          </h2>
          <p style={{ color: 'var(--ms-muted)' }}>
            Private scan before download. Not a public parent upload.
          </p>
          <form
            className="ms-staff-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!docFile) {
                setError('Choose a file.');
                return;
              }
              setBusy(true);
              setError(null);
              try {
                const token = await browserCsrfToken();
                const body = new FormData();
                body.set('title', docFile.name);
                body.set('file', docFile);
                const res = await fetch(`/api/v1/admissions/applications/${app.id}/documents`, {
                  method: 'POST',
                  credentials: 'include',
                  headers: { 'x-csrf-token': token },
                  body,
                });
                const data = (await res.json()) as { document?: AdmissionDoc; message?: string };
                if (!res.ok || !data.document) {
                  setError(data.message ?? 'Document was not stored.');
                  return;
                }
                setDocuments((prev) => [data.document!, ...prev]);
                setDocFile(null);
                setMessage(`Stored ${data.document.documentNumber}.`);
              } finally {
                setBusy(false);
              }
            }}
          >
            <input
              type="file"
              onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
              disabled={busy}
            />
            <Button type="submit" disabled={busy}>
              Upload document
            </Button>
          </form>
          <ul>
            {documents.length === 0 ? <li>No documents yet.</li> : null}
            {documents.map((d) => (
              <li key={d.id}>
                {d.title} · {d.lifecycle}/{d.scanStatus}
                {d.downloadable ? (
                  <>
                    {' '}
                    <a href={`/api/v1/documents/${d.id}/download`}>Download</a>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canEdit && app.status === 'accepted' ? (
        <section className="ms-card" aria-labelledby="adm-enrol">
          <h2 id="adm-enrol" style={{ marginTop: 0, color: 'var(--ms-blue)' }}>
            Convert to enrolment
          </h2>
          <form onSubmit={enrol}>
            <label className="ms-label" htmlFor="adm-class">
              Class
            </label>
            <select
              id="adm-class"
              className="ms-input"
              value={classGroupId}
              onChange={(e) => setClassGroupId(e.target.value)}
              required
              disabled={busy || classes.length === 0}
              style={{ marginBottom: '1rem' }}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Button type="submit" disabled={busy || !classGroupId}>
              Enrol student
            </Button>
          </form>
        </section>
      ) : null}
    </div>
  );
}
