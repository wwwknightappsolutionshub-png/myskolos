'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Row = { id: string; name: string; memberCount: number; active: boolean; code?: string };
type Member = { staffProfileId: string | null; name: string };

function CatalogueCard({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <article className="ms-staff-catalogue-card">
      <h3>{title}</h3>
      {rows.length === 0 ? <p className="ms-staff-catalogue-empty">None yet.</p> : null}
      <ul className="ms-staff-catalogue-list">
        {rows.map((row) => (
          <li key={row.id}>
            <strong>{row.code ? `${row.name} (${row.code})` : row.name}</strong>
            <span>
              {row.memberCount} member{row.memberCount === 1 ? '' : 's'}
              {row.active ? '' : ' · inactive'}
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}

export function StaffCataloguesPanel() {
  const [departments, setDepartments] = useState<Row[]>([]);
  const [groups, setGroups] = useState<Row[]>([]);
  const [employmentTypes, setEmploymentTypes] = useState<Row[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [deptName, setDeptName] = useState('');
  const [typeCode, setTypeCode] = useState('');
  const [typeName, setTypeName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [staffProfileId, setStaffProfileId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [employmentTypeId, setEmploymentTypeId] = useState('');
  const [groupId, setGroupId] = useState('');

  async function load() {
    const [d, g, e, s] = await Promise.all([
      browserApi('/staff/catalogues/departments', { method: 'GET', csrf: false }),
      browserApi('/staff/catalogues/groups', { method: 'GET', csrf: false }),
      browserApi('/staff/catalogues/employment-types', { method: 'GET', csrf: false }),
      browserApi('/staff', { method: 'GET', csrf: false }),
    ]);
    if (!d.ok || !g.ok || !e.ok) {
      setError('Could not load staff catalogues.');
      return;
    }
    const dBody = (await d.json()) as { departments?: Row[] };
    const gBody = (await g.json()) as { groups?: Row[] };
    const eBody = (await e.json()) as { employmentTypes?: Row[] };
    setDepartments(dBody.departments ?? []);
    setGroups(gBody.groups ?? []);
    setEmploymentTypes(eBody.employmentTypes ?? []);
    if (s.ok) {
      const sBody = (await s.json()) as { members?: Member[] };
      setMembers((sBody.members ?? []).filter((m) => m.staffProfileId));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function post(path: string, body: unknown) {
    setError(null);
    setMessage(null);
    const res = await browserApi(path, { method: 'POST', csrf: true, body: JSON.stringify(body) });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      setError(data.message ?? 'Save was refused.');
      return;
    }
    setMessage('Saved.');
    await load();
  }

  return (
    <div className="ms-staff-catalogues">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <section className="ms-staff-card" aria-labelledby="staff-catalogues-current">
        <header className="ms-staff-card__head">
          <div>
            <p className="ms-staff-card__kicker">Catalogues</p>
            <h2 id="staff-catalogues-current">Current lists</h2>
          </div>
        </header>
        <p className="ms-staff-card__lede">
          Departments, groups, and employment types used on staff profiles and assignments.
        </p>
        <div className="ms-staff-catalogues-grid">
          <CatalogueCard title="Departments" rows={departments} />
          <CatalogueCard title="Groups" rows={groups} />
          <CatalogueCard title="Employment types" rows={employmentTypes} />
        </div>
      </section>

      <section className="ms-staff-card" aria-labelledby="staff-catalogues-add">
        <header className="ms-staff-card__head">
          <div>
            <p className="ms-staff-card__kicker">Add entries</p>
            <h2 id="staff-catalogues-add">Extend catalogues</h2>
          </div>
        </header>
        <div className="ms-staff-catalogues-forms">
          <form
            className="ms-staff-catalogue-form"
            onSubmit={(ev: FormEvent) => {
              ev.preventDefault();
              void post('/staff/catalogues/departments', { name: deptName });
            }}
          >
            <h3>Department</h3>
            <TextField
              label="Name"
              name="departmentName"
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
            />
            <Button type="submit">Save department</Button>
          </form>
          <form
            className="ms-staff-catalogue-form"
            onSubmit={(ev: FormEvent) => {
              ev.preventDefault();
              void post('/staff/catalogues/employment-types', { code: typeCode, name: typeName });
            }}
          >
            <h3>Employment type</h3>
            <TextField label="Code" name="typeCode" value={typeCode} onChange={(e) => setTypeCode(e.target.value)} />
            <TextField label="Name" name="typeName" value={typeName} onChange={(e) => setTypeName(e.target.value)} />
            <Button type="submit">Save employment type</Button>
          </form>
          <form
            className="ms-staff-catalogue-form"
            onSubmit={(ev: FormEvent) => {
              ev.preventDefault();
              void post('/staff/catalogues/groups', { name: groupName });
            }}
          >
            <h3>Group</h3>
            <TextField label="Name" name="groupName" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
            <Button type="submit">Save group</Button>
          </form>
        </div>
      </section>

      <section className="ms-staff-card ms-staff-card--flow" aria-labelledby="staff-catalogues-assign">
        <header className="ms-staff-card__head">
          <div>
            <p className="ms-staff-card__kicker">Assignment</p>
            <h2 id="staff-catalogues-assign">Link staff to catalogues</h2>
          </div>
        </header>
        <form
          className="ms-staff-form"
          onSubmit={(ev: FormEvent) => {
            ev.preventDefault();
            void post('/staff/catalogues/assignments', {
              staffProfileId,
              departmentId: departmentId || null,
              employmentTypeId: employmentTypeId || null,
              groupIds: groupId ? [groupId] : [],
            });
          }}
        >
          <label className="ms-staff-select">
            Staff
            <SelectMenu
              value={staffProfileId}
              onChange={setStaffProfileId}
              required
              options={[
                { value: '', label: 'Choose staff' },
                ...members.map((m) => ({ value: String(m.staffProfileId ?? ''), label: m.name })),
              ]}
            />
          </label>
          <div className="ms-staff-two">
            <label className="ms-staff-select">
              Department
              <SelectMenu
                value={departmentId}
                onChange={setDepartmentId}
                options={[
                  { value: '', label: 'None' },
                  ...departments.map((d) => ({ value: String(d.id), label: d.name })),
                ]}
              />
            </label>
            <label className="ms-staff-select">
              Employment type
              <SelectMenu
                value={employmentTypeId}
                onChange={setEmploymentTypeId}
                options={[
                  { value: '', label: 'None' },
                  ...employmentTypes.map((d) => ({ value: String(d.id), label: d.name })),
                ]}
              />
            </label>
          </div>
          <label className="ms-staff-select">
            Group
            <SelectMenu
              value={groupId}
              onChange={setGroupId}
              options={[
                { value: '', label: 'None' },
                ...groups.map((d) => ({ value: String(d.id), label: d.name })),
              ]}
            />
          </label>
          <div className="ms-staff-actions">
            <Button type="submit">Save assignment</Button>
          </div>
        </form>
      </section>
    </div>
  );
}