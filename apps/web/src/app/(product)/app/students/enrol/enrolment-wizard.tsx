'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Year = { id: string; name: string };
type Klass = { id: string; name: string; academicYearId: string };

const STEPS = ['Class', 'Student', 'Guardian', 'Contact', 'Review'] as const;

function splitGuardianName(full: string): { givenName: string; familyName: string } {
  const parts = full.trim().split(/\s+/);
  if (parts.length === 0) return { givenName: 'Guardian', familyName: 'Contact' };
  if (parts.length === 1) return { givenName: parts[0]!, familyName: '—' };
  return { givenName: parts[0]!, familyName: parts.slice(1).join(' ') };
}

/** EX-08: five-step enrolment wizard; one save at the end via the existing students API. */
export function EnrolmentWizard({
  years,
  classes,
}: {
  years: Year[];
  classes: Klass[];
}) {
  const [step, setStep] = useState(0);
  const [yearId, setYearId] = useState(years[0]?.id ?? '');
  const [classId, setClassId] = useState('');
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const yearClasses = useMemo(
    () => classes.filter((c) => c.academicYearId === yearId),
    [classes, yearId],
  );

  useEffect(() => {
    if (!classId && yearClasses[0]) setClassId(yearClasses[0].id);
  }, [yearClasses, classId]);

  function next() {
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  }
  function back() {
    setStep((s) => Math.max(0, s - 1));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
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
          dateOfBirth: dob,
          gender: gender || 'unspecified',
          ...(admissionNumber.trim() ? { admissionNumber: admissionNumber.trim() } : {}),
          ...(email.trim() ? { contactEmail: email.trim() } : {}),
          ...(address.trim() ? { addressLine: address.trim() } : {}),
          guardian: { givenName: g.givenName, familyName: g.familyName, relationship: 'guardian' },
        }),
      });
      if (!res.ok) {
        setError('Enrolment was not saved.');
        return;
      }
      const data = (await res.json()) as { student?: { admissionNumber?: string } };
      setMessage(`Student ${data.student?.admissionNumber ?? ''} enrolled.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ms-enrol-wizard" aria-label="Enrolment wizard">
      <ol className="ms-enrol-steps">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === step ? 'step' : undefined} className={i <= step ? 'is-active' : ''}>
            <span>{i + 1}</span> {label}
          </li>
        ))}
      </ol>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert role="status">{message}</Alert> : null}
      <form onSubmit={step === STEPS.length - 1 ? submit : (ev) => { ev.preventDefault(); next(); }}>
        {step === 0 ? (
          <fieldset>
            <legend>Step 1 — Class placement</legend>
            <SelectMenu className="ms-input" value={yearId} onChange={(v) => { setYearId(v); setClassId(''); }} options={[...years.map((y) => ({ value: String(y.id), label: y.name }))]} />
            <SelectMenu className="ms-input" value={classId} required onChange={setClassId} options={[{ value: "", label: "Select class" }, ...yearClasses.map((c) => ({ value: String(c.id), label: c.name }))]} />
          </fieldset>
        ) : null}
        {step === 1 ? (
          <fieldset>
            <legend>Step 2 — Student identity</legend>
            <TextField label="First name" value={givenName} onChange={(e) => setGivenName(e.target.value)} required />
            <TextField label="Last name" value={familyName} onChange={(e) => setFamilyName(e.target.value)} required />
            <TextField label="Date of birth" type="date" value={dob} onChange={(e) => setDob(e.target.value)} required />
            <TextField label="Gender" value={gender} onChange={(e) => setGender(e.target.value)} hint="Optional" />
            <TextField label="Admission number" value={admissionNumber} onChange={(e) => setAdmissionNumber(e.target.value)} hint="Optional" />
          </fieldset>
        ) : null}
        {step === 2 ? (
          <fieldset>
            <legend>Step 3 — Guardian</legend>
            <TextField label="Guardian full name" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} required />
          </fieldset>
        ) : null}
        {step === 3 ? (
          <fieldset>
            <legend>Step 4 — Contact</legend>
            <TextField label="Student email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <TextField label="Home address" value={address} onChange={(e) => setAddress(e.target.value)} />
          </fieldset>
        ) : null}
        {step === 4 ? (
          <fieldset>
            <legend>Step 5 — Review</legend>
            <p>
              {givenName} {familyName} → class {yearClasses.find((c) => c.id === classId)?.name ?? '—'}; guardian{' '}
              {guardianName || '—'}.
            </p>
          </fieldset>
        ) : null}
        <div className="ms-enrol-wizard-nav">
          {step > 0 ? (
            <button type="button" className="ms-led-secondary" onClick={back} disabled={busy}>
              Back
            </button>
          ) : (
            <Link href="/app/students" className="ms-led-secondary">
              Directory
            </Link>
          )}
          <button type="submit" className="ms-led-primary" disabled={busy}>
            {step === STEPS.length - 1 ? 'Enrol student' : 'Continue'}
          </button>
        </div>
      </form>
    </section>
  );
}