'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Staff = {
  id: string;
  staffNumber: string;
  givenName: string;
  familyName: string;
  employmentStatus: string;
  jobTitle: string | null;
  department: string | null;
  startedOn: string | null;
  endedOn: string | null;
  accountEmail: string | null;
  accountStatus: string | null;
  phoneWhatsapp: string | null;
  addressLine: string | null;
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
  accountNumberMasked: string | null;
};

type PayItem = {
  id: string;
  kind: 'earning' | 'deduction';
  code: string;
  description: string;
  amountKobo: number;
};

function nairaLabel(kobo: number): string {
  return `NGN ${Math.floor(kobo / 100)}.${String(kobo % 100).padStart(2, '0')}`;
}

function nairaToKobo(raw: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(raw.trim())) return null;
  const [whole, frac = ''] = raw.trim().split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

export function StaffDetailClient({
  staff: initial,
  payItems: initialItems,
  formTeacherAssignments,
  teachingAssignments,
}: {
  staff: Staff;
  payItems: PayItem[];
  formTeacherAssignments: Array<{ id: string; className: string; status: string }>;
  teachingAssignments: Array<{
    id: string;
    className: string;
    subjectCode: string;
    status: string;
  }>;
}) {
  const [staff, setStaff] = useState(initial);
  const [items, setItems] = useState(initialItems);
  const [givenName, setGivenName] = useState(initial.givenName);
  const [familyName, setFamilyName] = useState(initial.familyName);
  const [jobTitle, setJobTitle] = useState(initial.jobTitle ?? '');
  const [department, setDepartment] = useState(initial.department ?? '');
  const [phone, setPhone] = useState(initial.phoneWhatsapp ?? '');
  const [address, setAddress] = useState(initial.addressLine ?? '');
  const [startedOn, setStartedOn] = useState(initial.startedOn ?? '');
  const [endedOn, setEndedOn] = useState(initial.endedOn ?? '');
  const [employmentStatus, setEmploymentStatus] = useState(initial.employmentStatus);
  const [bankName, setBankName] = useState(initial.bankName ?? '');
  const [accountName, setAccountName] = useState(initial.accountName ?? '');
  const [accountNumber, setAccountNumber] = useState(initial.accountNumber ?? '');
  const [kind, setKind] = useState<'earning' | 'deduction'>('earning');
  const [code, setCode] = useState('BASIC');
  const [description, setDescription] = useState('Basic pay');
  const [naira, setNaira] = useState('250000.00');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/staff/${staff.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        givenName,
        familyName,
        jobTitle: jobTitle || null,
        department: department || null,
        phoneWhatsapp: phone || null,
        addressLine: address || null,
        startedOn: startedOn || null,
        endedOn: endedOn || null,
        employmentStatus,
        bankName: bankName || null,
        accountName: accountName || null,
        accountNumber: accountNumber || null,
      }),
    });
    const data = (await res.json()) as { code?: string; staff?: Staff };
    setBusy(false);
    if (!res.ok) {
      setError(data.code ?? 'Unable to update staff');
      return;
    }
    if (data.staff) setStaff(data.staff);
    setMessage('Staff profile updated.');
  }

  async function onAddItem(e: FormEvent) {
    e.preventDefault();
    const amountKobo = nairaToKobo(naira);
    if (amountKobo == null || amountKobo <= 0) {
      setError('Amount must be a positive NGN value with at most two decimals.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const next = [
      ...items.map((item) => ({
        kind: item.kind,
        code: item.code,
        description: item.description,
        amountKobo: item.amountKobo,
      })),
      { kind, code, description, amountKobo },
    ];
    const res = await browserApi(`/staff/${staff.id}/pay-items`, {
      method: 'PUT',
      body: JSON.stringify({ items: next }),
    });
    const data = (await res.json()) as { code?: string; payItems?: PayItem[] };
    setBusy(false);
    if (!res.ok) {
      setError(data.code ?? 'Unable to save compensation');
      return;
    }
    setItems(data.payItems ?? []);
    setMessage('Compensation configuration saved.');
  }

  return (
    <div className="ms-staff-detail" data-hydrated="true">
      <div className="ms-staff-detail-hero">
        <div>
          <p style={{ margin: 0 }}>
            <Link href="/app/staff">Staff directory</Link>
          </p>
          <h2>
            {staff.givenName} {staff.familyName}
          </h2>
          <p className="ms-staff-detail-meta">
            {staff.staffNumber}
            {staff.accountEmail ? ` · ${staff.accountEmail}` : ' · no linked login'}
            {` · ${staff.employmentStatus}`}
            {staff.accountStatus ? ` · login ${staff.accountStatus}` : ''}
          </p>
        </div>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}
      <div className="ms-staff-detail-grid">
      <section className="ms-staff-detail-card">
        <h3>Profile</h3>
      <form onSubmit={onSave} className="ms-staff-form">
        <TextField
          id="detail-given"
          label="Given name"
          value={givenName}
          onChange={(e) => setGivenName(e.target.value)}
        />
        <TextField
          id="detail-family"
          label="Family name"
          value={familyName}
          onChange={(e) => setFamilyName(e.target.value)}
        />
        <TextField
          id="detail-title"
          label="Job title"
          value={jobTitle}
          onChange={(e) => setJobTitle(e.target.value)}
        />
        <TextField
          id="detail-dept"
          label="Department"
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
        />
        <TextField
          id="detail-phone"
          label="Phone"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          maxLength={40}
        />
        <TextField
          id="detail-address"
          label="Address"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
        <TextField
          id="detail-started"
          label="Started on"
          type="date"
          value={startedOn}
          onChange={(e) => setStartedOn(e.target.value)}
        />
        <TextField
          id="detail-ended"
          label="Ended on"
          type="date"
          value={endedOn}
          onChange={(e) => setEndedOn(e.target.value)}
        />
        <TextField
          id="detail-bank"
          label="Bank name"
          value={bankName}
          onChange={(e) => setBankName(e.target.value)}
        />
        <TextField
          id="detail-acct-name"
          label="Account name"
          value={accountName}
          onChange={(e) => setAccountName(e.target.value)}
        />
        <TextField
          id="detail-acct-no"
          label="Account number (10 digits)"
          value={accountNumber}
          onChange={(e) => setAccountNumber(e.target.value)}
        />
        {staff.accountNumberMasked ? (
          <p style={{ color: 'var(--ms-muted)', margin: 0 }}>
            Stored account {staff.accountNumberMasked}. Used for offline payroll bank export only.
          </p>
        ) : null}
        <label htmlFor="staff-status">
          Employment status
          <SelectMenu id="staff-status" value={employmentStatus} onChange={setEmploymentStatus} options={[{ value: "active", label: "active" }, { value: "inactive", label: "inactive" }, { value: "suspended", label: "suspended" }]} />
        </label>
        <Button type="submit" disabled={busy}>
          Save profile
        </Button>
      </form>
      </section>
      <section className="ms-staff-detail-card">
      <h3>Compensation</h3>
      <p style={{ color: 'var(--ms-muted)', marginTop: 0 }}>
        School-configured amounts only. Not a statutory tax, pension or minimum-wage calculation.
      </p>
      {items.length === 0 ? (
        <p>No configured earnings or deductions.</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              {item.kind} {item.code}: {item.description} · {nairaLabel(item.amountKobo)}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onAddItem} style={{ display: 'grid', gap: '0.75rem', maxWidth: '28rem' }}>
        <label htmlFor="pay-kind">
          Item kind
          <SelectMenu id="pay-kind" value={kind} onChange={(v) => setKind(v as 'earning' | 'deduction')} options={[{ value: "earning", label: "earning" }, { value: "deduction", label: "deduction" }]} />
        </label>
        <TextField
          id="pay-code"
          label="Item code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <TextField
          id="pay-desc"
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <TextField
          id="pay-amount"
          label="Amount (NGN)"
          value={naira}
          onChange={(e) => setNaira(e.target.value)}
        />
        <Button type="submit" disabled={busy}>
          Save compensation item
        </Button>
      </form>
      </section>
      <section className="ms-staff-detail-card">
      <h3>Assignments</h3>
      {formTeacherAssignments.length === 0 && teachingAssignments.length === 0 ? (
        <p style={{ color: 'var(--ms-muted)' }}>No teaching or form-teacher assignments.</p>
      ) : (
        <ul>
          {formTeacherAssignments.map((row) => (
            <li key={row.id}>
              Form teacher · {row.className} · {row.status}
            </li>
          ))}
          {teachingAssignments.map((row) => (
            <li key={row.id}>
              Teaching · {row.className} {row.subjectCode} · {row.status}
            </li>
          ))}
        </ul>
      )}
      </section>
      </div>
    </div>
  );
}
