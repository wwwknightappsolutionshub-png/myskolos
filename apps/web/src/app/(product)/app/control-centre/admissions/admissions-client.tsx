'use client';

import { useState } from 'react';
import { Alert } from '@myskolos/ui';
import { CtrlCard, CtrlPage, patchControl } from '../ctrl-kit';
import type { ControlBundle, FieldAsk } from '../control-data';

const FIELD_ROWS: Array<{ key: string; label: string }> = [
  { key: 'middleName', label: 'Child’s middle name' },
  { key: 'previousSchool', label: 'Previous school' },
  { key: 'previousClass', label: 'Previous class' },
  { key: 'homeAddress', label: 'Home address' },
  { key: 'religion', label: 'Religion' },
  { key: 'stateOfOrigin', label: 'State of origin' },
  { key: 'medicalNeeds', label: 'Medical needs or allergies' },
  { key: 'secondGuardian', label: 'A second parent or guardian' },
];

const DOC_ROWS: Array<{ key: string; label: string }> = [
  { key: 'photo', label: 'Passport photograph' },
  { key: 'birthCert', label: 'Birth certificate' },
  { key: 'lastReport', label: 'Last school report or results' },
];

export function AdmissionsSettingsClient({ data }: { data: ControlBundle }) {
  const s = data.settings;
  const [online, setOnline] = useState(s.admissionsOnline);
  const [intro, setIntro] = useState(s.admissionsIntro);
  const [openIds, setOpenIds] = useState<string[]>(s.admissionsOpenGradeIds);
  const [fields, setFields] = useState<Record<string, FieldAsk>>(s.admissionsFields);
  const [notifySms, setNotifySms] = useState(s.admissionsNotifySms);
  const [copyEmail, setCopyEmail] = useState(s.admissionsCopyEmail ?? '');
  const [letter, setLetter] = useState(s.admissionsOfferLetter);
  const [officers, setOfficers] = useState<string[]>(s.admissionsOfficerAccountIds);
  const [questions, setQuestions] = useState<string[]>(s.extraQuestions);
  const [docs, setDocs] = useState<string[]>(s.extraDocuments);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  function toggleGrade(id: string) {
    setOpenIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function saveMain() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await patchControl({
        admissionsOnline: online,
        admissionsIntro: intro,
        admissionsOpenGradeIds: openIds,
        admissionsFields: fields,
        admissionsNotifySms: notifySms,
        admissionsCopyEmail: copyEmail || null,
        admissionsOfferLetter: letter,
        extraQuestions: questions,
        extraDocuments: docs,
      });
      setOk('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  async function saveOfficers() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await patchControl({ admissionsOfficerAccountIds: officers });
      setOk('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  const applyUrl = `https://${data.host}/apply`;

  return (
    <CtrlPage
      title="Admissions"
      detail="Your online application form, and who hears about each new application."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <CtrlCard>
        <strong>Taking applications</strong>
        <label className="ms-ccpg-check">
          <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} />
          <span>
            <b>Take applications online</b>
            <em>Families can apply at your form’s address.</em>
          </span>
        </label>
        <p>
          Your form: <span className="ms-ccpg-link">{applyUrl}</span>
        </p>
        <p className="ms-ccpg-muted">The public form is listed here; it is not a live apply page yet.</p>
        <label className="ms-ccpg-label">
          Introduction at the top of the form (optional)
          <textarea value={intro} onChange={(e) => setIntro(e.target.value)} rows={3} />
        </label>
        <p className="ms-ccpg-label">Classes open for application</p>
        <div className="ms-ccpg-grades">
          {data.grades.map((g) => (
            <label key={g.id} className="ms-ccpg-check">
              <input
                type="checkbox"
                checked={openIds.includes(g.id)}
                onChange={() => toggleGrade(g.id)}
              />
              {g.displayName}
            </label>
          ))}
        </div>
      </CtrlCard>
      <CtrlCard>
        <strong>What the form asks</strong>
        <p className="ms-ccpg-muted">
          The child’s names, date of birth, gender and class, and one parent’s name, relationship, phone
          and email, are always asked.
        </p>
        <ul className="ms-ccpg-fields">
          {FIELD_ROWS.map((row) => (
            <li key={row.key}>
              <span>{row.label}</span>
              <select
                value={fields[row.key] ?? 'optional'}
                onChange={(e) =>
                  setFields((prev) => ({ ...prev, [row.key]: e.target.value as FieldAsk }))
                }
              >
                <option value="optional">Optional</option>
                <option value="required">Required</option>
                <option value="off">Not asked</option>
              </select>
            </li>
          ))}
        </ul>
        <p className="ms-ccpg-label">Documents</p>
        <ul className="ms-ccpg-fields">
          {DOC_ROWS.map((row) => (
            <li key={row.key}>
              <span>{row.label}</span>
              <select
                value={fields[row.key] ?? 'optional'}
                onChange={(e) =>
                  setFields((prev) => ({ ...prev, [row.key]: e.target.value as FieldAsk }))
                }
              >
                <option value="optional">Optional</option>
                <option value="required">Required</option>
                <option value="off">Not asked</option>
              </select>
            </li>
          ))}
          {docs.map((label, i) => (
            <li key={`d-${i}`}>
              <span>{label}</span>
              <button type="button" className="ms-ccpg-textbtn" onClick={() => setDocs((p) => p.filter((_, j) => j !== i))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="ms-led-secondary"
          onClick={() => {
            const label = window.prompt('Document name');
            if (label?.trim()) setDocs((p) => [...p, label.trim()]);
          }}
        >
          Ask for another document
        </button>
        <p className="ms-ccpg-label">Your own questions</p>
        {questions.map((q, i) => (
          <p key={`q-${i}`}>
            {q}{' '}
            <button type="button" className="ms-ccpg-textbtn" onClick={() => setQuestions((p) => p.filter((_, j) => j !== i))}>
              Remove
            </button>
          </p>
        ))}
        <button
          type="button"
          className="ms-led-secondary"
          onClick={() => {
            const label = window.prompt('Question');
            if (label?.trim()) setQuestions((p) => [...p, label.trim()]);
          }}
        >
          Add a question
        </button>
      </CtrlCard>
      <CtrlCard>
        <strong>Who is told</strong>
        <p className="ms-ccpg-muted">
          Every new application goes to the owner, admins and Admissions officers by app notification and
          email.
        </p>
        <label className="ms-ccpg-check">
          <input type="checkbox" checked={notifySms} onChange={(e) => setNotifySms(e.target.checked)} />
          <span>
            <b>Also by SMS</b>
            <em>Each SMS costs money. At most 30 a day are sent; after that, email and the app only.</em>
          </span>
        </label>
        <label className="ms-ccpg-label">
          Also email a copy to (optional)
          <input
            value={copyEmail}
            onChange={(e) => setCopyEmail(e.target.value)}
            placeholder="admissions@yourschool.ng"
          />
        </label>
      </CtrlCard>
      <CtrlCard>
        <strong>Default offer letter</strong>
        <p className="ms-ccpg-muted">
          Sent in full when you offer a place: the fees, what to bring, the resumption date and any
          deadline to accept. You can change it for each offer.
        </p>
        <textarea value={letter} onChange={(e) => setLetter(e.target.value)} rows={6} />
      </CtrlCard>
      <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void saveMain()}>
        Save admissions settings
      </button>
      <CtrlCard>
        <strong>Admissions officers</strong>
        <p className="ms-ccpg-muted">
          The owner and admins handle applications. You can also let any member of staff do it; they keep
          their own role.
        </p>
        {data.staff.length === 0 ? <p className="ms-ccpg-muted">No other staff yet.</p> : null}
        {data.staff.map((st) => (
          <label key={st.id} className="ms-ccpg-check">
            <input
              type="checkbox"
              checked={officers.includes(st.id)}
              onChange={() =>
                setOfficers((prev) =>
                  prev.includes(st.id) ? prev.filter((x) => x !== st.id) : [...prev, st.id],
                )
              }
            />
            {st.displayName}
            {st.isOwner ? ' (Owner)' : ''}
          </label>
        ))}
        <button type="button" className="ms-led-secondary" disabled={busy} onClick={() => void saveOfficers()}>
          Save admissions officers
        </button>
      </CtrlCard>
    </CtrlPage>
  );
}
