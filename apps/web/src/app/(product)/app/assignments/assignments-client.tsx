'use client';

import { FormEvent, useId, useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Staff = {
  id: string;
  accountId: string | null;
  staffNumber: string;
  givenName: string;
  familyName: string;
  employmentStatus: string;
  accountEmail: string | null;
};
type TeacherAccount = {
  id: string;
  email: string;
  displayName: string;
  status: string;
  staffProfileId: string | null;
};
type FormAssignment = {
  id: string;
  staffProfileId: string;
  staffName: string;
  staffNumber: string;
  classGroupId: string;
  className: string;
  academicYearName: string;
  startsOn: string;
  endsOn: string | null;
  status: string;
};
type TeachAssignment = {
  id: string;
  staffProfileId: string;
  staffName: string;
  staffNumber: string;
  classSubjectOfferingId: string;
  className: string;
  subjectCode: string;
  subjectName: string;
  academicYearName: string;
  startsOn: string;
  endsOn: string | null;
  status: string;
};

type Tab = 'form' | 'teaching' | 'staff';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function AssignmentsClient({
  canEdit,
  staff: initialStaff,
  teacherAccounts: initialAccounts,
  formAssignments: initialForm,
  teachingAssignments: initialTeach,
  classes,
  offerings,
  years,
  subjects,
}: {
  canEdit: boolean;
  staff: Staff[];
  teacherAccounts: TeacherAccount[];
  formAssignments: FormAssignment[];
  teachingAssignments: TeachAssignment[];
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  offerings: Array<{ id: string; classGroupId: string; subjectId: string; academicYearId: string }>;
  years: Array<{ id: string; name: string }>;
  subjects: Array<{ id: string; code: string; name: string; active: boolean }>;
}) {
  const uid = useId();
  const [tab, setTab] = useState<Tab>('form');
  const [staff, setStaff] = useState(initialStaff);
  const [teacherAccounts, setTeacherAccounts] = useState(initialAccounts);
  const [formAssignments, setFormAssignments] = useState(initialForm);
  const [teachingAssignments, setTeachingAssignments] = useState(initialTeach);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [formQ, setFormQ] = useState('');
  const [formStatus, setFormStatus] = useState('');
  const [teachQ, setTeachQ] = useState('');
  const [teachStatus, setTeachStatus] = useState('');
  const [staffQ, setStaffQ] = useState('');

  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [accountId, setAccountId] = useState(
    initialAccounts.find((a) => !a.staffProfileId)?.id ?? '',
  );
  const [formStaffId, setFormStaffId] = useState(
    initialStaff.find((s) => s.employmentStatus === 'active' && s.accountId)?.id ?? '',
  );
  const [formClassId, setFormClassId] = useState(classes[0]?.id ?? '');
  const [formStarts, setFormStarts] = useState(todayIso());
  const [teachStaffId, setTeachStaffId] = useState(
    initialStaff.find((s) => s.employmentStatus === 'active' && s.accountId)?.id ?? '',
  );
  const [teachOfferingId, setTeachOfferingId] = useState(offerings[0]?.id ?? '');
  const [teachStarts, setTeachStarts] = useState(todayIso());
  const [assignOpen, setAssignOpen] = useState(false);

  const yearName = useMemo(() => new Map(years.map((y) => [y.id, y.name])), [years]);
  const subjectName = useMemo(
    () => new Map(subjects.map((s) => [s.id, `${s.code} ${s.name}`])),
    [subjects],
  );
  const className = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);

  const assignableStaff = staff.filter((s) => s.employmentStatus === 'active' && s.accountId);
  const unlinkedTeachers = teacherAccounts.filter(
    (a) => !a.staffProfileId && a.status === 'active',
  );
  const classesWithoutForm = classes.filter(
    (c) => !formAssignments.some((a) => a.classGroupId === c.id && a.status === 'active'),
  );
  const offeringsWithoutTeacher = offerings.filter(
    (o) =>
      !teachingAssignments.some((a) => a.classSubjectOfferingId === o.id && a.status === 'active'),
  );

  const filteredForm = useMemo(() => {
    const q = formQ.trim().toLowerCase();
    return formAssignments.filter((a) => {
      if (formStatus && a.status !== formStatus) return false;
      if (!q) return true;
      return (
        a.staffName.toLowerCase().includes(q) ||
        a.className.toLowerCase().includes(q) ||
        a.staffNumber.toLowerCase().includes(q) ||
        a.academicYearName.toLowerCase().includes(q)
      );
    });
  }, [formAssignments, formQ, formStatus]);

  const filteredTeach = useMemo(() => {
    const q = teachQ.trim().toLowerCase();
    return teachingAssignments.filter((a) => {
      if (teachStatus && a.status !== teachStatus) return false;
      if (!q) return true;
      return (
        a.staffName.toLowerCase().includes(q) ||
        a.className.toLowerCase().includes(q) ||
        a.subjectName.toLowerCase().includes(q) ||
        a.subjectCode.toLowerCase().includes(q) ||
        a.academicYearName.toLowerCase().includes(q)
      );
    });
  }, [teachingAssignments, teachQ, teachStatus]);

  const filteredStaff = useMemo(() => {
    const q = staffQ.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter(
      (s) =>
        s.givenName.toLowerCase().includes(q) ||
        s.familyName.toLowerCase().includes(q) ||
        s.staffNumber.toLowerCase().includes(q) ||
        (s.accountEmail ?? '').toLowerCase().includes(q),
    );
  }, [staff, staffQ]);

  async function refresh() {
    const [s, f, t] = await Promise.all([
      browserApi('/staff', { method: 'GET', csrf: false }),
      browserApi('/form-teacher-assignments', { method: 'GET', csrf: false }),
      browserApi('/teaching-assignments', { method: 'GET', csrf: false }),
    ]);
    if (s.ok) {
      const data = (await s.json()) as { staff: Staff[]; teacherAccounts: TeacherAccount[] };
      setStaff(data.staff);
      setTeacherAccounts(data.teacherAccounts);
      const nextAssignable = data.staff.find(
        (x) => x.employmentStatus === 'active' && x.accountId,
      );
      if (nextAssignable) {
        if (!data.staff.some((x) => x.id === formStaffId)) setFormStaffId(nextAssignable.id);
        if (!data.staff.some((x) => x.id === teachStaffId)) setTeachStaffId(nextAssignable.id);
      }
    }
    if (f.ok) {
      const data = (await f.json()) as { assignments: FormAssignment[] };
      setFormAssignments(data.assignments);
    }
    if (t.ok) {
      const data = (await t.json()) as { assignments: TeachAssignment[] };
      setTeachingAssignments(data.assignments);
    }
  }

  async function createStaff(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/staff', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          givenName,
          familyName,
          accountId: accountId || null,
        }),
      });
      if (!res.ok) {
        setError('Staff record was not created.');
        return;
      }
      setMessage('Staff record saved.');
      setGivenName('');
      setFamilyName('');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function createForm(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/form-teacher-assignments', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          staffProfileId: formStaffId,
          classGroupId: formClassId,
          startsOn: formStarts,
        }),
      });
      if (!res.ok) {
        setError(
          'Form-teacher assignment was not created. Check for an existing active assignment.',
        );
        return;
      }
      setMessage('Form-teacher assignment saved.');
      setAssignOpen(false);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function createTeaching(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/teaching-assignments', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          staffProfileId: teachStaffId,
          classSubjectOfferingId: teachOfferingId,
          startsOn: teachStarts,
        }),
      });
      if (!res.ok) {
        setError('Teaching assignment was not created. Check for an existing active assignment.');
        return;
      }
      setMessage('Teaching assignment saved.');
      setAssignOpen(false);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function endForm(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/form-teacher-assignments/${id}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ status: 'ended', endsOn: todayIso() }),
      });
      if (!res.ok) {
        setError('Could not end form-teacher assignment.');
        return;
      }
      setMessage('Form-teacher assignment ended.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function endTeaching(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/teaching-assignments/${id}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ status: 'ended', endsOn: todayIso() }),
      });
      if (!res.ok) {
        setError('Could not end teaching assignment.');
        return;
      }
      setMessage('Teaching assignment ended.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-asg">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <div className="ms-asg-tabs" role="tablist" aria-label="Assignment registers">
        <button
          type="button"
          role="tab"
          className={`ms-asg-tab${tab === 'form' ? ' ms-asg-tab-on' : ''}`}
          aria-selected={tab === 'form'}
          onClick={() => setTab('form')}
        >
          Form teachers
        </button>
        <button
          type="button"
          role="tab"
          className={`ms-asg-tab${tab === 'teaching' ? ' ms-asg-tab-on' : ''}`}
          aria-selected={tab === 'teaching'}
          onClick={() => setTab('teaching')}
        >
          Subject teaching
        </button>
        <button
          type="button"
          role="tab"
          className={`ms-asg-tab${tab === 'staff' ? ' ms-asg-tab-on' : ''}`}
          aria-selected={tab === 'staff'}
          onClick={() => setTab('staff')}
        >
          Staff foundation
        </button>
      </div>

      {tab === 'form' ? (
        <section className="ms-asg-panel" aria-labelledby={`${uid}-form`}>
          <div className="ms-asg-panel-head">
            <div className="ms-asg-title-row">
              <h2 id={`${uid}-form`}>Form-teacher assignments</h2>
              <span className="ms-asg-count">{filteredForm.length}</span>
            </div>
            {canEdit ? (
              <button
                type="button"
                className="ms-asg-btn-primary"
                disabled={busy || assignableStaff.length === 0 || classes.length === 0}
                onClick={() => setAssignOpen(true)}
              >
                + Assign form teacher
              </button>
            ) : null}
          </div>
          <p className="ms-asg-sub">
            One active form teacher per class (engineering default). Grants daily-register access for
            that class — subject teaching does not.
            {classesWithoutForm.length > 0
              ? ` Missing: ${classesWithoutForm.map((c) => c.name).join(', ')}.`
              : ''}
          </p>

          <div className="ms-asg-command">
            <div className="ms-asg-command-find">
              <input
                className="ms-input ms-asg-find-input"
                value={formQ}
                onChange={(e) => setFormQ(e.target.value)}
                placeholder="Filter staff, class or year…"
                aria-label="Filter form-teacher assignments"
              />
              <select
                className="ms-input ms-asg-find-select"
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="">Any status</option>
                <option value="active">Active</option>
                <option value="ended">Ended</option>
              </select>
            </div>
          </div>

          <div className="ms-asg-table-wrap">
            <table className="ms-asg-table">
              <thead>
                <tr>
                  <th scope="col">Staff</th>
                  <th scope="col">Class</th>
                  <th scope="col">Year</th>
                  <th scope="col">Starts</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredForm.length === 0 ? (
                  <tr className="ms-asg-empty-row">
                    <td colSpan={6}>
                      <div className="ms-asg-empty-board">
                        <p className="ms-asg-empty-title">No form-teacher assignments</p>
                        <p className="ms-asg-empty-copy">
                          Assign a linked active staff member to a class to open daily registers.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredForm.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <strong>{a.staffName}</strong>
                        <span className="ms-asg-muted"> · {a.staffNumber}</span>
                      </td>
                      <td>
                        <span className="ms-asg-chip">{a.className}</span>
                      </td>
                      <td>{a.academicYearName}</td>
                      <td className="ms-asg-num">{a.startsOn}</td>
                      <td>
                        <span className={`ms-asg-pill ms-asg-pill-${a.status}`}>{a.status}</span>
                      </td>
                      <td>
                        {canEdit && a.status === 'active' ? (
                          <button
                            type="button"
                            className="ms-asg-btn-ghost"
                            disabled={busy}
                            onClick={() => void endForm(a.id)}
                          >
                            End
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'teaching' ? (
        <section className="ms-asg-panel" aria-labelledby={`${uid}-teach`}>
          <div className="ms-asg-panel-head">
            <div className="ms-asg-title-row">
              <h2 id={`${uid}-teach`}>Subject teaching assignments</h2>
              <span className="ms-asg-count">{filteredTeach.length}</span>
            </div>
            {canEdit ? (
              <button
                type="button"
                className="ms-asg-btn-primary"
                disabled={busy || assignableStaff.length === 0 || offerings.length === 0}
                onClick={() => setAssignOpen(true)}
              >
                + Assign subject teacher
              </button>
            ) : null}
          </div>
          <p className="ms-asg-sub">
            One active teacher per class-subject offering (engineering default). Does not grant
            daily-register access.
            {offeringsWithoutTeacher.length > 0
              ? ` Uncovered offerings: ${offeringsWithoutTeacher.length}.`
              : ''}
          </p>

          <div className="ms-asg-command">
            <div className="ms-asg-command-find">
              <input
                className="ms-input ms-asg-find-input"
                value={teachQ}
                onChange={(e) => setTeachQ(e.target.value)}
                placeholder="Filter staff, class or subject…"
                aria-label="Filter teaching assignments"
              />
              <select
                className="ms-input ms-asg-find-select"
                value={teachStatus}
                onChange={(e) => setTeachStatus(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="">Any status</option>
                <option value="active">Active</option>
                <option value="ended">Ended</option>
              </select>
            </div>
          </div>

          <div className="ms-asg-table-wrap">
            <table className="ms-asg-table">
              <thead>
                <tr>
                  <th scope="col">Staff</th>
                  <th scope="col">Class</th>
                  <th scope="col">Subject</th>
                  <th scope="col">Year</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredTeach.length === 0 ? (
                  <tr className="ms-asg-empty-row">
                    <td colSpan={6}>
                      <div className="ms-asg-empty-board">
                        <p className="ms-asg-empty-title">No teaching assignments</p>
                        <p className="ms-asg-empty-copy">
                          Assign staff to a class-subject offering from Academics.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredTeach.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <strong>{a.staffName}</strong>
                      </td>
                      <td>
                        <span className="ms-asg-chip">{a.className}</span>
                      </td>
                      <td>
                        {a.subjectCode} {a.subjectName}
                      </td>
                      <td>{a.academicYearName}</td>
                      <td>
                        <span className={`ms-asg-pill ms-asg-pill-${a.status}`}>{a.status}</span>
                      </td>
                      <td>
                        {canEdit && a.status === 'active' ? (
                          <button
                            type="button"
                            className="ms-asg-btn-ghost"
                            disabled={busy}
                            onClick={() => void endTeaching(a.id)}
                          >
                            End
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'staff' ? (
        <section className="ms-asg-panel" aria-labelledby={`${uid}-staff`}>
          <div className="ms-asg-panel-head">
            <div className="ms-asg-title-row">
              <h2 id={`${uid}-staff`}>Staff foundation</h2>
              <span className="ms-asg-count">{filteredStaff.length}</span>
            </div>
          </div>
          <p className="ms-asg-sub">
            Assignment-ready staff need an active employment status and a linked teacher account.
            Full HR lives under Staff.
          </p>

          <div className="ms-asg-command">
            <div className="ms-asg-command-find">
              <input
                className="ms-input ms-asg-find-input"
                value={staffQ}
                onChange={(e) => setStaffQ(e.target.value)}
                placeholder="Filter staff…"
                aria-label="Filter staff"
              />
            </div>
          </div>

          <div className="ms-asg-table-wrap">
            <table className="ms-asg-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Staff #</th>
                  <th scope="col">Account</th>
                  <th scope="col">Employment</th>
                </tr>
              </thead>
              <tbody>
                {filteredStaff.length === 0 ? (
                  <tr className="ms-asg-empty-row">
                    <td colSpan={4}>
                      <div className="ms-asg-empty-board">
                        <p className="ms-asg-empty-title">No staff records yet</p>
                        <p className="ms-asg-empty-copy">Create a staff profile below to assign.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredStaff.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <strong>
                          {s.givenName} {s.familyName}
                        </strong>
                      </td>
                      <td className="ms-asg-num">{s.staffNumber}</td>
                      <td>{s.accountEmail ?? 'Not linked'}</td>
                      <td>
                        <span className={`ms-asg-pill ms-asg-pill-${s.employmentStatus}`}>
                          {s.employmentStatus}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {canEdit ? (
            <form className="ms-asg-create" onSubmit={createStaff}>
              <h3>Create staff</h3>
              <div className="ms-asg-create-grid">
                <input
                  className="ms-input"
                  value={givenName}
                  onChange={(e) => setGivenName(e.target.value)}
                  placeholder="Given name"
                  required
                  disabled={busy}
                  aria-label="Given name"
                />
                <input
                  className="ms-input"
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  placeholder="Family name"
                  required
                  disabled={busy}
                  aria-label="Family name"
                />
                <select
                  className="ms-input"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  disabled={busy}
                  aria-label="Teacher account"
                >
                  <option value="">Not linked</option>
                  {unlinkedTeachers.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.displayName} ({a.email})
                    </option>
                  ))}
                </select>
                <button type="submit" className="ms-asg-btn-primary" disabled={busy}>
                  Create staff
                </button>
              </div>
            </form>
          ) : null}
        </section>
      ) : null}

      {assignOpen && canEdit ? (
        <div className="ms-asg-modal-root" role="presentation">
          <button
            type="button"
            className="ms-asg-modal-backdrop"
            aria-label="Close"
            onClick={() => setAssignOpen(false)}
          />
          <div
            className="ms-asg-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-assign`}
          >
            <h3 id={`${uid}-assign`}>
              {tab === 'teaching' ? 'Assign subject teacher' : 'Assign form teacher'}
            </h3>
            {tab === 'teaching' ? (
              <form className="ms-asg-modal-form" onSubmit={createTeaching}>
                <label className="ms-label" htmlFor={`${uid}-t-staff`}>
                  Staff
                </label>
                <select
                  id={`${uid}-t-staff`}
                  className="ms-input"
                  value={teachStaffId}
                  onChange={(e) => setTeachStaffId(e.target.value)}
                  required
                  disabled={busy}
                >
                  {assignableStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.givenName} {s.familyName} ({s.staffNumber})
                    </option>
                  ))}
                </select>
                <label className="ms-label" htmlFor={`${uid}-t-off`}>
                  Class-subject offering
                </label>
                <select
                  id={`${uid}-t-off`}
                  className="ms-input"
                  value={teachOfferingId}
                  onChange={(e) => setTeachOfferingId(e.target.value)}
                  required
                  disabled={busy}
                >
                  {offerings.map((o) => (
                    <option key={o.id} value={o.id}>
                      {className.get(o.classGroupId)} / {subjectName.get(o.subjectId)} (
                      {yearName.get(o.academicYearId)})
                    </option>
                  ))}
                </select>
                <label className="ms-label" htmlFor={`${uid}-t-start`}>
                  Starts on
                </label>
                <input
                  id={`${uid}-t-start`}
                  className="ms-input"
                  type="date"
                  value={teachStarts}
                  onChange={(e) => setTeachStarts(e.target.value)}
                  required
                  disabled={busy}
                />
                <div className="ms-asg-modal-actions">
                  <button type="button" className="ms-asg-btn-ghost" onClick={() => setAssignOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="ms-asg-btn-primary" disabled={busy}>
                    Save assignment
                  </button>
                </div>
              </form>
            ) : (
              <form className="ms-asg-modal-form" onSubmit={createForm}>
                <label className="ms-label" htmlFor={`${uid}-f-staff`}>
                  Staff
                </label>
                <select
                  id={`${uid}-f-staff`}
                  className="ms-input"
                  value={formStaffId}
                  onChange={(e) => setFormStaffId(e.target.value)}
                  required
                  disabled={busy}
                >
                  {assignableStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.givenName} {s.familyName} ({s.staffNumber})
                    </option>
                  ))}
                </select>
                <label className="ms-label" htmlFor={`${uid}-f-class`}>
                  Class
                </label>
                <select
                  id={`${uid}-f-class`}
                  className="ms-input"
                  value={formClassId}
                  onChange={(e) => setFormClassId(e.target.value)}
                  required
                  disabled={busy}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({yearName.get(c.academicYearId) ?? ''})
                    </option>
                  ))}
                </select>
                <label className="ms-label" htmlFor={`${uid}-f-start`}>
                  Starts on
                </label>
                <input
                  id={`${uid}-f-start`}
                  className="ms-input"
                  type="date"
                  value={formStarts}
                  onChange={(e) => setFormStarts(e.target.value)}
                  required
                  disabled={busy}
                />
                <div className="ms-asg-modal-actions">
                  <button type="button" className="ms-asg-btn-ghost" onClick={() => setAssignOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="ms-asg-btn-primary" disabled={busy}>
                    Save assignment
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
