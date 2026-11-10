'use client';

import { FormEvent, useState } from 'react';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

export type StaffProfileFields = {
  givenName: string;
  familyName: string;
  jobTitle: string | null;
  department: string | null;
  startedOn: string | null;
  phoneWhatsapp: string | null;
  addressLine: string | null;
  staffNumber: string;
  employmentStatus: string;
  accountEmail: string | null;
};

export function StaffProfileForm({ staff }: { staff: StaffProfileFields }) {
  const [givenName, setGivenName] = useState(staff.givenName);
  const [familyName, setFamilyName] = useState(staff.familyName);
  const [jobTitle, setJobTitle] = useState(staff.jobTitle ?? '');
  const [department, setDepartment] = useState(staff.department ?? '');
  const [startedOn, setStartedOn] = useState(staff.startedOn ?? '');
  const [phoneWhatsapp, setPhoneWhatsapp] = useState(staff.phoneWhatsapp ?? '');
  const [addressLine, setAddressLine] = useState(staff.addressLine ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function onSave(ev: FormEvent) {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/portal/staff', {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({
          givenName: givenName.trim(),
          familyName: familyName.trim(),
          jobTitle: jobTitle.trim() || null,
          department: department.trim() || null,
          startedOn: startedOn.trim() || null,
          phoneWhatsapp: phoneWhatsapp.trim() || null,
          addressLine: addressLine.trim() || null,
        }),
      });
      const data = (await res.json()) as { message?: string; code?: string };
      if (!res.ok) {
        setError(data.message || data.code || 'Profile was not saved');
        return;
      }
      setMessage('Profile saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ms-about-form" onSubmit={onSave}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}
      <TextField
        id="about-given"
        label="Given name"
        value={givenName}
        onChange={(e) => setGivenName(e.target.value)}
        disabled={busy}
        required
      />
      <TextField
        id="about-family"
        label="Family name"
        value={familyName}
        onChange={(e) => setFamilyName(e.target.value)}
        disabled={busy}
        required
      />
      <TextField
        id="about-title"
        label="Job title"
        value={jobTitle}
        onChange={(e) => setJobTitle(e.target.value)}
        disabled={busy}
      />
      <TextField
        id="about-dept"
        label="Department"
        value={department}
        onChange={(e) => setDepartment(e.target.value)}
        disabled={busy}
      />
      <TextField
        id="about-started"
        label="Started on"
        type="date"
        value={startedOn}
        onChange={(e) => setStartedOn(e.target.value)}
        disabled={busy}
      />
      <TextField
        id="about-phone"
        label="Phone / WhatsApp"
        value={phoneWhatsapp}
        onChange={(e) => setPhoneWhatsapp(e.target.value)}
        disabled={busy}
      />
      <TextField
        id="about-address"
        label="Address"
        value={addressLine}
        onChange={(e) => setAddressLine(e.target.value)}
        disabled={busy}
      />
      <p className="ms-led-meta">
        Staff number {staff.staffNumber} · employment {staff.employmentStatus}
        {staff.accountEmail ? ` · ${staff.accountEmail}` : ''}. Employment status and pay stay with
        school admin / bursar.
      </p>
      <button type="submit" className="ms-led-primary" disabled={busy}>
        Save profile
      </button>
    </form>
  );
}
