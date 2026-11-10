'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { RoleDeskCards } from '@/components/dash/RoleDeskCards';
import { HOSTEL_DESK_CARDS } from '@/lib/role-desk';
import { TimePickerField } from '../time-picker-field';

type Caps = {
  admin?: boolean;
  houseMaster?: boolean;
  parent?: boolean;
  student?: boolean;
  formTeacher?: boolean;
  canSetup?: boolean;
  canOps?: boolean;
  canRead?: boolean;
};

type Ctx = {
  caps: Caps;
  years: Array<{ id: string; name: string }>;
  terms: Array<{ id: string; academicYearId: string; name: string }>;
};

type Hostel = {
  id: string;
  name: string;
  genderFor: 'boys' | 'girls';
  amountKobo: number;
  houseMasterNames: string;
  roomCount: number;
  boarderCount: number;
  customFields: Array<{ label: string; value: string }>;
  rooms?: Array<{ id: string; name: string; beds: number }>;
  houseMasters?: Array<{ id: string; accountId: string; name: string; contact: string; status: string }>;
};

type Boarder = {
  id: string;
  studentId: string;
  name: string;
  studentNumber: string;
  className: string;
  classTeacher: string;
  roomName: string;
  occupants: number;
};

function Modal({
  title,
  onClose,
  children,
  size,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  size?: 'setup';
}) {
  return (
    <div className="ms-led-modal-root">
      <button type="button" className="ms-led-modal-backdrop" aria-label="Close" onClick={onClose} />
      <div
        className={size === 'setup' ? 'ms-led-modal ms-transport-modal-setup' : 'ms-led-modal ms-transport-modal'}
        role="dialog"
        aria-modal="true"
      >
        <div className="ms-led-modal-head">
          <h2>{title}</h2>
          <button type="button" className="ms-led-modal-close" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="ms-led-modal-body">{children}</div>
      </div>
    </div>
  );
}

function formatNaira(kobo: number): string {
  if (!kobo) return 'Free';
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export type HostelTab = 'hub' | 'list' | 'masters' | 'incidents' | 'boys' | 'girls' | 'visitors' | 'leave' | 'occupancy';

export function HostelsClient({
  roles,
  initialTab = 'hub',
}: {
  roles: string[];
  initialTab?: HostelTab;
}) {
  const router = useRouter();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalToast, setModalToast] = useState('');
  const tab = initialTab;
  const houseDesk =
    roles.includes('house_master') && !roles.includes('school_admin') && !roles.includes('teacher');
  const hubHref = houseDesk ? '/app' : '/app/facilities/hostels';
  function setTab(next: HostelTab) {
    router.push(next === 'hub' ? hubHref : `/app/facilities/hostels/${next}`);
  }
  const [addOpen, setAddOpen] = useState(false);
  const [modal, setModal] = useState<null | 'hostel' | 'master' | 'incident' | 'boarder'>(null);
  const [boarderHostelId, setBoarderHostelId] = useState('');
  const [boarderRooms, setBoarderRooms] = useState<Array<{ id: string; name: string; beds: number }>>([]);
  const [leaveHostelId, setLeaveHostelId] = useState('');
  const [leaveStudents, setLeaveStudents] = useState<Boarder[]>([]);
  const [hostels, setHostels] = useState<Hostel[]>([]);
  const [detail, setDetail] = useState<Hostel | null>(null);
  const [masters, setMasters] = useState<Array<Record<string, string>>>([]);
  const [incidents, setIncidents] = useState<Array<Record<string, string>>>([]);
  const [boarders, setBoarders] = useState<Boarder[]>([]);
  const [occupancy, setOccupancy] = useState<
    Array<{ hostelName: string; roomName: string; beds: number; occupied: number; free: number; genderFor: string }>
  >([]);
  const [visitors, setVisitors] = useState<Array<Record<string, string>>>([]);
  const [leaveOuts, setLeaveOuts] = useState<Array<Record<string, string>>>([]);
  const [yearId, setYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [feeNaira, setFeeNaira] = useState('0');
  const [customFields, setCustomFields] = useState<Array<{ label: string; value: string }>>([{ label: '', value: '' }]);
  const [pupils, setPupils] = useState<Array<{ id: string; name: string; admissionNumber: string | null; gender: string | null }>>([]);
  const [staffHits, setStaffHits] = useState<Array<{ accountId: string; name: string; email: string | null }>>([]);
  const [staffQ, setStaffQ] = useState('');
  const [staffAccountId, setStaffAccountId] = useState('');
  const [fatalityCode, setFatalityCode] = useState<'none' | 'injury' | 'fatality'>('none');
  const readOnly = Boolean(ctx && !ctx.caps.canSetup && !ctx.caps.canOps);

  const yearTerms = useMemo(
    () => (ctx?.terms ?? []).filter((t) => t.academicYearId === yearId),
    [ctx, yearId],
  );

  useEffect(() => {
    if (!modalToast) return;
    const t = window.setTimeout(() => setModalToast(''), 2000);
    return () => window.clearTimeout(t);
  }, [modalToast]);

  const loadCtx = useCallback(async () => {
    const res = await browserApi('/hostels/context', { method: 'GET', csrf: false });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Unable to load Hostels');
      return;
    }
    const next = (await res.json()) as Ctx;
    setCtx(next);
    if (!yearId && next.years[0]) setYearId(next.years[0].id);
  }, [yearId]);

  useEffect(() => {
    void loadCtx();
  }, [loadCtx]);

  useEffect(() => {
    if (!yearTerms.length) {
      if (termId) setTermId('');
      return;
    }
    if (!yearTerms.some((t) => t.id === termId)) {
      setTermId(yearTerms[0]!.id);
    }
  }, [yearTerms, termId]);

  async function loadHostels() {
    const res = await browserApi('/hostels', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { hostels: Hostel[] };
    setHostels(body.hostels ?? []);
  }

  async function loadLeaveOuts() {
    const res = await browserApi('/hostels/leave-outs', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { leaveOuts: Array<Record<string, string>> };
    setLeaveOuts(body.leaveOuts ?? []);
  }

  async function loadBoarders(genderTab: string, academicTermId: string) {
    const g = genderTab === 'girls' ? 'girls' : 'boys';
    const q = academicTermId ? `&academicTermId=${encodeURIComponent(academicTermId)}` : '';
    const res = await browserApi(`/hostels/boarders?genderFor=${g}${q}`, { method: 'GET', csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { boarders: Boarder[] };
    setBoarders(body.boarders ?? []);
  }

  async function openHostel(id: string) {
    const res = await browserApi(`/hostels/${id}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Unable to load hostel');
      return;
    }
    const body = (await res.json()) as { hostel: Hostel };
    setDetail(body.hostel);
    setFeeNaira(String((body.hostel.amountKobo ?? 0) / 100));
    setCustomFields((body.hostel.customFields ?? []).concat([{ label: '', value: '' }]));
    setStaffQ('');
    setStaffAccountId('');
    setStaffHits([]);
  }

  useEffect(() => {
    if (tab === 'list' || tab === 'visitors' || tab === 'leave' || tab === 'boys' || tab === 'girls' || tab === 'incidents' || tab === 'masters' || tab === 'occupancy') {
      void loadHostels();
    }
    if (tab === 'masters') {
      void browserApi('/hostels/house-masters', { method: 'GET', csrf: false })
        .then((r) => r.json())
        .then((b) => setMasters(b.houseMasters ?? []));
    }
    if (tab === 'incidents') {
      void browserApi('/hostels/incidents', { method: 'GET', csrf: false })
        .then((r) => r.json())
        .then((b) => setIncidents(b.incidents ?? []));
    }
    if (tab === 'boys' || tab === 'girls') void loadBoarders(tab, termId);
    if (tab === 'occupancy' && termId) {
      void browserApi(`/hostels/occupancy?academicTermId=${encodeURIComponent(termId)}`, {
        method: 'GET',
        csrf: false,
      }).then(async (res) => {
        if (!res.ok) return;
        const body = (await res.json()) as { rooms?: typeof occupancy };
        setOccupancy(body.rooms ?? []);
      });
    }
    if (tab === 'visitors') {
      void browserApi('/hostels/visitors', { method: 'GET', csrf: false })
        .then((r) => r.json())
        .then((b) => setVisitors(b.visitors ?? []));
    }
    if (tab === 'leave') void loadLeaveOuts();
  }, [tab, termId]);

  useEffect(() => {
    if (tab !== 'leave' || !leaveHostelId) {
      setLeaveStudents([]);
      return;
    }
    const q = termId ? `&academicTermId=${encodeURIComponent(termId)}` : '';
    void browserApi(`/hostels/boarders?hostelId=${encodeURIComponent(leaveHostelId)}${q}`, {
      method: 'GET',
      csrf: false,
    })
      .then((r) => r.json())
      .then((b: { boarders?: Boarder[] }) => setLeaveStudents(b.boarders ?? []));
  }, [tab, leaveHostelId, termId]);

  useEffect(() => {
    if (!boarderHostelId) {
      setBoarderRooms([]);
      return;
    }
    void browserApi(`/hostels/${boarderHostelId}`, { method: 'GET', csrf: false })
      .then((r) => r.json())
      .then((b: { hostel?: Hostel }) => setBoarderRooms(b.hostel?.rooms ?? []));
  }, [boarderHostelId]);

  useEffect(() => {
    if (!yearId || !ctx?.caps.canSetup) return;
    void browserApi(`/hostels/pupils?academicYearId=${encodeURIComponent(yearId)}`, { method: 'GET', csrf: false })
      .then((r) => r.json())
      .then((b) => setPupils(b.pupils ?? []));
  }, [yearId, ctx?.caps.canSetup]);

  useEffect(() => {
    if (staffQ.trim().length < 1 || !ctx?.caps.canSetup) {
      setStaffHits([]);
      return;
    }
    const handle = window.setTimeout(() => {
      void browserApi(`/hostels/staff?q=${encodeURIComponent(staffQ.trim())}`, { method: 'GET', csrf: false })
        .then((r) => r.json())
        .then((b) => setStaffHits(b.staff ?? []));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [staffQ, ctx?.caps.canSetup]);

  async function createHostel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/hostels', {
      method: 'POST',
      body: JSON.stringify({ name: fd.get('name'), genderFor: fd.get('genderFor') }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not save hostel');
      return;
    }
    const body = (await res.json()) as { hostel: Hostel };
    setModal(null);
    setModalToast('Hostel created.');
    void openHostel(body.hostel.id);
    void loadHostels();
  }

  async function patchHostel(body: Record<string, unknown>, okToast: string) {
    if (!detail) return;
    const res = await browserApi(`/hostels/${detail.id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = (await res.json()) as { message?: string };
      setError(err.message ?? 'Could not save hostel');
      return;
    }
    setModalToast(okToast);
    void openHostel(detail.id);
    void loadHostels();
  }

  async function saveDetails(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await patchHostel(
      { name: fd.get('name'), genderFor: fd.get('genderFor') },
      'Hostel details saved.',
    );
  }

  async function saveFee(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const naira = Number(String(feeNaira).replace(/,/g, ''));
    await patchHostel(
      { amountKobo: Math.round((Number.isFinite(naira) ? naira : 0) * 100) },
      'Hostel fee saved.',
    );
  }

  async function saveCustomFields(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await patchHostel(
      { customFields: customFields.filter((c) => c.label.trim()) },
      'Custom fields saved.',
    );
  }

  async function addHouseMasterToDetail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail || !staffAccountId) return;
    const res = await browserApi('/hostels/house-masters', {
      method: 'POST',
      body: JSON.stringify({ staffAccountId, hostelId: detail.id }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not assign house master');
      return;
    }
    setStaffAccountId('');
    setStaffQ('');
    setStaffHits([]);
    setModalToast('House master assigned.');
    void openHostel(detail.id);
    void loadHostels();
  }

  async function addRoom(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail) return;
    const fd = new FormData(e.currentTarget);
    const res = await browserApi(`/hostels/${detail.id}/rooms`, {
      method: 'POST',
      body: JSON.stringify({ name: fd.get('roomName'), beds: Number(fd.get('beds')) }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not add room');
      return;
    }
    setModalToast('Room added.');
    e.currentTarget.reset();
    void openHostel(detail.id);
  }

  async function assignBoarder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const hostelId = String(fd.get('hostelId') || detail?.id || '');
    if (!hostelId) return;
    const res = await browserApi(`/hostels/${hostelId}/boarders`, {
      method: 'POST',
      body: JSON.stringify({
        studentId: fd.get('studentId'),
        roomId: fd.get('roomId'),
        academicYearId: yearId,
        academicTermId: termId,
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not assign boarder');
      return;
    }
    setModalToast('Boarder assigned. Termly parent charge created in Accounts Hub.');
    if (modal === 'boarder') {
      setModal(null);
      setBoarderHostelId('');
      void loadBoarders(tab, termId);
    }
    if (detail?.id === hostelId) void openHostel(hostelId);
  }

  async function saveHouseMaster(e: FormEvent) {
    e.preventDefault();
    if (!staffAccountId) return;
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const res = await browserApi('/hostels/house-masters', {
      method: 'POST',
      body: JSON.stringify({ staffAccountId, hostelId: fd.get('hostelId') }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not assign house master');
      return;
    }
    setModal(null);
    setStaffAccountId('');
    setStaffQ('');
    setModalToast('House master assigned.');
    setTab('masters');
  }

  async function fileIncident(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/hostels/incidents', {
      method: 'POST',
      body: JSON.stringify({
        hostelId: fd.get('hostelId') || null,
        title: fd.get('title'),
        location: fd.get('location'),
        incidentDate: fd.get('incidentDate'),
        incidentTime: String(fd.get('incidentTime') ?? '').slice(0, 5),
        fatalityCode,
        supportNeeds: fd.get('supportNeeds') || '',
        otherComments: fd.get('otherComments') || '',
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not file incident');
      return;
    }
    setModal(null);
    setFatalityCode('none');
    setModalToast('Incident reported. School admin notified.');
    setTab('incidents');
  }

  async function addVisitor(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/hostels/visitors', {
      method: 'POST',
      body: JSON.stringify({
        hostelId: fd.get('hostelId'),
        studentId: fd.get('studentId') || null,
        visitorName: fd.get('visitorName'),
        purpose: fd.get('purpose') || '',
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not record visitor');
      return;
    }
    setModalToast('Visitor signed in.');
    e.currentTarget.reset();
    setTab('visitors');
  }

  async function addLeave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/hostels/leave-outs', {
      method: 'POST',
      body: JSON.stringify({
        hostelId: fd.get('hostelId'),
        studentId: fd.get('studentId'),
        startsOn: fd.get('startsOn'),
        endsOn: fd.get('endsOn'),
        reason: fd.get('reason'),
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not record leave-out');
      return;
    }
    setModalToast('Leave-out recorded on the calendar.');
    e.currentTarget.reset();
    setLeaveHostelId('');
    setLeaveStudents([]);
    void loadLeaveOuts();
  }

  if (!ctx && !error) return <p>Loading Hostels…</p>;

  const createMenu =
    ctx?.caps.canSetup || ctx?.caps.canOps ? (
      <div className="ms-transport-add">
        <button type="button" className="ms-led-primary" onClick={() => setAddOpen((v) => !v)}>
          Create New
        </button>
        {addOpen ? (
          <ul className="ms-led-suggest ms-transport-add-menu" role="menu">
            {ctx.caps.canSetup ? (
              <li>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddOpen(false);
                    setModal('hostel');
                  }}
                >
                  Hostel
                </button>
              </li>
            ) : null}
            {ctx.caps.canSetup ? (
              <li>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddOpen(false);
                    void loadHostels();
                    setModal('master');
                  }}
                >
                  House Master
                </button>
              </li>
            ) : null}
            {ctx.caps.canOps ? (
              <li>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddOpen(false);
                    void loadHostels();
                    setModal('incident');
                  }}
                >
                  Incidents
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
    ) : null;

  return (
    <div className="ms-desk ms-house-desk">
      {modalToast ? (
        <div className="ms-transport-toast-full" role="status">
          <p>{modalToast}</p>
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      {tab === 'hub' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <div>
              <h2>Hostel tools</h2>
              <p>Open a board. Each card is one hostel job on this school host.</p>
            </div>
            {createMenu}
          </header>
          <RoleDeskCards cards={HOSTEL_DESK_CARDS} label="Hostel tools" />
        </section>
      ) : (
        <p className="ms-house-back">
          <a className="ms-led-secondary" href={hubHref}>
            {houseDesk ? 'Dashboard' : 'All hostel tools'}
          </a>
        </p>
      )}

      {tab === 'list' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <div>
              <h2>House Lists</h2>
              <p>Open a hostel to manage house masters, rooms, boarders and fees.</p>
            </div>
            {ctx?.caps.canSetup ? (
              <button type="button" className="ms-led-primary" onClick={() => setModal('hostel')}>
                +Add New
              </button>
            ) : null}
          </header>
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-hostel-table ms-house-table ms-house-table--list">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>For</th>
                  <th>House master(s)</th>
                  <th className="ms-hostel-num">Fee</th>
                  <th className="ms-hostel-num">Rooms</th>
                  <th className="ms-hostel-num">Boarders</th>
                </tr>
              </thead>
              <tbody>
                {hostels.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No hostels yet.</td>
                  </tr>
                ) : (
                  hostels.map((h) => (
                    <tr key={h.id}>
                      <td>
                        <button type="button" className="ms-transport-link" onClick={() => void openHostel(h.id)}>
                          {h.name}
                        </button>
                      </td>
                      <td>{h.genderFor === 'boys' ? 'Boys' : 'Girls'}</td>
                      <td>{h.houseMasterNames || '—'}</td>
                      <td className="ms-hostel-num">{formatNaira(h.amountKobo)}</td>
                      <td className="ms-hostel-num">{h.roomCount}</td>
                      <td className="ms-hostel-num">{h.boarderCount}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'masters' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <div>
              <h2>House Masters</h2>
              <p>Staff assigned to a hostel. Each house master can belong to one hostel only.</p>
            </div>
            {ctx?.caps.canSetup ? (
              <button
                type="button"
                className="ms-led-primary"
                onClick={() => {
                  void loadHostels();
                  setModal('master');
                }}
              >
                +Add New
              </button>
            ) : null}
          </header>
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-hostel-table ms-house-table ms-house-table--masters">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Hostel</th>
                  <th>Contact</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {masters.length === 0 ? (
                  <tr>
                    <td colSpan={4}>No house masters yet.</td>
                  </tr>
                ) : (
                  masters.map((m) => (
                    <tr key={String(m.id)}>
                      <td>{m.name}</td>
                      <td>{m.hostelName}</td>
                      <td>{m.contact || '—'}</td>
                      <td>{m.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'incidents' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <div>
              <h2>Incident</h2>
              <p>Hostel incidents only. School admin is notified when one is filed.</p>
            </div>
            {ctx?.caps.canOps ? (
              <button
                type="button"
                className="ms-led-primary"
                onClick={() => {
                  void loadHostels();
                  setModal('incident');
                }}
              >
                +Add New
              </button>
            ) : null}
          </header>
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-hostel-table ms-house-table ms-house-table--incidents">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Hostel</th>
                  <th>Location</th>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Fatality</th>
                </tr>
              </thead>
              <tbody>
                {incidents.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No hostel incidents yet.</td>
                  </tr>
                ) : (
                  incidents.map((i) => (
                    <tr key={String(i.id)}>
                      <td>{i.title}</td>
                      <td>{i.hostelName || '—'}</td>
                      <td>{i.location}</td>
                      <td>{i.incidentDate}</td>
                      <td>{i.incidentTime}</td>
                      <td>{i.fatalityCode}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'boys' || tab === 'girls' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <div>
              <h2>{tab === 'boys' ? 'Boys Only' : 'Girls Only'}</h2>
              <p>Boarders in {tab === 'boys' ? 'boys' : 'girls'} hostels for the selected term.</p>
            </div>
            {ctx?.caps.canSetup ? (
              <button
                type="button"
                className="ms-led-primary"
                onClick={() => {
                  void loadHostels();
                  setBoarderHostelId('');
                  setBoarderRooms([]);
                  setModal('boarder');
                }}
              >
                +Add New
              </button>
            ) : null}
          </header>
          <div className="ms-transport-filters">
            <label className="ms-field">
              <span className="ms-label">Academic year</span>
              <select className="ms-input" value={yearId} onChange={(e) => setYearId(e.target.value)}>
                {(ctx?.years ?? []).map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ms-field">
              <span className="ms-label">Term</span>
              <select className="ms-input" value={termId} onChange={(e) => setTermId(e.target.value)}>
                {yearTerms.length === 0 ? <option value="">Select one</option> : null}
                {yearTerms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-hostel-table ms-house-table ms-house-table--boarders">
              <thead>
                <tr>
                  <th>Name of student</th>
                  <th>Students ID</th>
                  <th>Class</th>
                  <th>Class teacher</th>
                  <th>Room No</th>
                  <th className="ms-hostel-num">Occupants</th>
                </tr>
              </thead>
              <tbody>
                {boarders.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No boarders for this filter.</td>
                  </tr>
                ) : (
                  boarders.map((b) => (
                    <tr key={b.id}>
                      <td>{b.name}</td>
                      <td>{b.studentNumber}</td>
                      <td>{b.className}</td>
                      <td>{b.classTeacher}</td>
                      <td>{b.roomName}</td>
                      <td className="ms-hostel-num">{b.occupants}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'occupancy' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <div>
              <h2>Occupancy</h2>
              <p>Beds taken and free for the selected term. Full rooms cannot take another boarder.</p>
            </div>
          </header>
          <div className="ms-transport-filters">
            <label className="ms-field">
              <span className="ms-label">Academic year</span>
              <select className="ms-input" value={yearId} onChange={(e) => setYearId(e.target.value)}>
                {(ctx?.years ?? []).map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ms-field">
              <span className="ms-label">Term</span>
              <select className="ms-input" value={termId} onChange={(e) => setTermId(e.target.value)}>
                {yearTerms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-hostel-table">
              <thead>
                <tr>
                  <th>Hostel</th>
                  <th>For</th>
                  <th>Room</th>
                  <th className="ms-hostel-num">Beds</th>
                  <th className="ms-hostel-num">Taken</th>
                  <th className="ms-hostel-num">Free</th>
                </tr>
              </thead>
              <tbody>
                {occupancy.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No rooms for this term.</td>
                  </tr>
                ) : (
                  occupancy.map((r) => (
                    <tr key={`${r.hostelName}-${r.roomName}`}>
                      <td>{r.hostelName}</td>
                      <td>{r.genderFor}</td>
                      <td>{r.roomName}</td>
                      <td className="ms-hostel-num">{r.beds}</td>
                      <td className="ms-hostel-num">{r.occupied}</td>
                      <td className="ms-hostel-num">{r.free}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'visitors' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <div>
              <h2>Visitors Log</h2>
              <p>People signed in to a hostel. Sign out when they leave.</p>
            </div>
          </header>
          {ctx?.caps.canOps ? (
            <form className="ms-transport-assign" onSubmit={(e) => void addVisitor(e)}>
              <label className="ms-field">
                <span className="ms-label">Hostel</span>
                <select className="ms-input" name="hostelId" required defaultValue="">
                  <option value="">Select One</option>
                  {hostels.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </label>
              <TextField name="visitorName" label="Visitor name" required />
              <TextField name="purpose" label="Purpose" />
              <button type="submit" className="ms-led-primary">
                Sign in visitor
              </button>
            </form>
          ) : null}
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-hostel-table ms-house-table ms-house-table--visitors">
              <thead>
                <tr>
                  <th>Visitor</th>
                  <th>Hostel</th>
                  <th>Purpose</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {visitors.length === 0 ? (
                  <tr>
                    <td colSpan={5}>No visitors recorded.</td>
                  </tr>
                ) : (
                  visitors.map((v) => (
                    <tr key={String(v.id)}>
                      <td>{v.visitorName}</td>
                      <td>{v.hostelName}</td>
                      <td>{v.purpose || '—'}</td>
                      <td>{v.leftAt ? 'Left' : 'On site'}</td>
                      <td>
                        {ctx?.caps.canOps && !v.leftAt ? (
                          <button
                            type="button"
                            className="ms-transport-link"
                            onClick={() => {
                              void browserApi(`/hostels/visitors/${v.id}/checkout`, {
                                method: 'POST',
                                body: '{}',
                              }).then(() => setTab('visitors'));
                            }}
                          >
                            Sign out
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'leave' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <div>
              <h2>Leave-Out</h2>
              <p>Approved leave-outs are added to the school calendar.</p>
            </div>
          </header>
          {ctx?.caps.canOps ? (
            <form className="ms-hostel-leave-form" onSubmit={(e) => void addLeave(e)}>
              <div className="ms-hostel-datetime">
                <label className="ms-field">
                  <span className="ms-label">Hostel</span>
                  <select
                    className="ms-input"
                    name="hostelId"
                    required
                    value={leaveHostelId}
                    onChange={(e) => setLeaveHostelId(e.target.value)}
                  >
                    <option value="">Select One</option>
                    {hostels.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ms-field">
                  <span className="ms-label">Student</span>
                  <select className="ms-input" name="studentId" required disabled={!leaveHostelId}>
                    <option value="">Select One</option>
                    {leaveStudents.map((p) => (
                      <option key={p.studentId} value={p.studentId}>
                        {p.name}
                        {p.studentNumber && p.studentNumber !== '—' ? ` · ${p.studentNumber}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="ms-hostel-datetime">
                <TextField id="hs-leave-start" name="startsOn" label="Starts on" type="date" required />
                <TextField id="hs-leave-end" name="endsOn" label="Ends on" type="date" required />
              </div>
              <TextField id="hs-leave-reason" name="reason" label="Reason" required />
              <div className="ms-led-modal-actions">
                <button type="submit" className="ms-led-primary">
                  Record leave-out
                </button>
              </div>
            </form>
          ) : null}
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-hostel-table ms-house-table ms-house-table--leave">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Hostel</th>
                  <th>Dates</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {leaveOuts.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No leave-out requests yet.</td>
                  </tr>
                ) : (
                  leaveOuts.map((l) => (
                    <tr key={String(l.id)}>
                      <td>{l.studentName}</td>
                      <td>{l.hostelName}</td>
                      <td>
                        {l.startsOn} – {l.endsOn}
                      </td>
                      <td>{l.reason}</td>
                      <td>
                        <span className={`ms-hostel-status ms-hostel-status--${l.status}`}>{l.status}</span>
                      </td>
                      <td>
                        {ctx?.caps.canOps && l.status === 'pending' ? (
                          <button
                            type="button"
                            className="ms-transport-link"
                            onClick={() => {
                              void browserApi(`/hostels/leave-outs/${l.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'approved' }),
                              }).then(() => void loadLeaveOuts());
                            }}
                          >
                            Approve
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {modal === 'hostel' ? (
        <Modal title="New hostel" onClose={() => setModal(null)}>
          <form className="ms-hostel-stack" onSubmit={(e) => void createHostel(e)}>
            <TextField name="name" label="Name" required />
            <label className="ms-field">
              <span className="ms-label">For</span>
              <select className="ms-input" name="genderFor" required>
                <option value="boys">Boys</option>
                <option value="girls">Girls</option>
              </select>
            </label>
            <div className="ms-led-modal-actions">
              <Button type="submit">Create hostel</Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {modal === 'master' ? (
        <Modal title="Assign house master" onClose={() => setModal(null)}>
          <form className="ms-hostel-stack" onSubmit={(e) => void saveHouseMaster(e)}>
            <label className="ms-field">
              <span className="ms-label">Search staff</span>
              <input className="ms-input" value={staffQ} onChange={(e) => setStaffQ(e.target.value)} />
            </label>
            <ul className="ms-led-suggest" style={{ position: 'relative' }}>
              {staffHits.map((s) => (
                <li key={s.accountId}>
                  <button type="button" onClick={() => { setStaffAccountId(s.accountId); setStaffQ(s.name); }}>
                    {s.name}
                    {s.email ? ` · ${s.email}` : ''}
                  </button>
                </li>
              ))}
            </ul>
            <label className="ms-field">
              <span className="ms-label">Hostel</span>
              <select className="ms-input" name="hostelId" required defaultValue="">
                <option value="">Select One</option>
                {hostels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="ms-led-modal-actions">
              <Button type="submit" disabled={!staffAccountId}>
                Save house master
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {modal === 'boarder' ? (
        <Modal title={tab === 'girls' ? 'Assign girl boarder' : 'Assign boy boarder'} onClose={() => setModal(null)}>
          <form className="ms-hostel-stack" onSubmit={(e) => void assignBoarder(e)}>
            <label className="ms-field">
              <span className="ms-label">Hostel</span>
              <select
                className="ms-input"
                name="hostelId"
                required
                value={boarderHostelId}
                onChange={(e) => setBoarderHostelId(e.target.value)}
              >
                <option value="">Select One</option>
                {hostels
                  .filter((h) => h.genderFor === (tab === 'girls' ? 'girls' : 'boys'))
                  .map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="ms-field">
              <span className="ms-label">Student</span>
              <select className="ms-input" name="studentId" required>
                <option value="">Choose a student</option>
                {pupils
                  .filter((p) => (tab === 'girls' ? p.gender === 'female' : p.gender === 'male'))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.admissionNumber ? ` · ${p.admissionNumber}` : ''}
                    </option>
                  ))}
              </select>
            </label>
            <label className="ms-field">
              <span className="ms-label">Room</span>
              <select className="ms-input" name="roomId" required disabled={!boarderHostelId}>
                <option value="">Choose a room</option>
                {boarderRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {r.beds} beds
                  </option>
                ))}
              </select>
            </label>
            <p className="ms-led-meta">
              {termId ? 'The selected year and term on this tab are used for the assignment and the termly charge.' : 'Choose a term on this tab first.'}
            </p>
            <div className="ms-led-modal-actions">
              <button type="submit" className="ms-led-primary" disabled={!termId}>
                Assign + create termly charge
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {modal === 'incident' ? (
        <Modal title="Hostel incident" onClose={() => setModal(null)}>
          <form className="ms-hostel-stack" onSubmit={(e) => void fileIncident(e)}>
            <label className="ms-field">
              <span className="ms-label">Hostel</span>
              <select className="ms-input" name="hostelId">
                <option value="">Unspecified</option>
                {hostels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </label>
            <TextField id="hs-inc-title" name="title" label="Title of incident" required />
            <TextField id="hs-inc-location" name="location" label="Location of incident" required />
            <div className="ms-hostel-datetime">
              <TextField id="hs-inc-date" name="incidentDate" label="Date of incident" type="date" required />
              <TimePickerField id="hs-inc-time" name="incidentTime" label="Time of incident" required />
            </div>
            <fieldset className="ms-transport-fatality">
              <legend>Fatality of incident</legend>
              <div className="ms-transport-fatality-cards">
                {(['none', 'injury', 'fatality'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    className={
                      fatalityCode === code
                        ? 'ms-transport-fatality-card ms-transport-fatality-card--on'
                        : 'ms-transport-fatality-card'
                    }
                    onClick={() => setFatalityCode(code)}
                  >
                    {code === 'none' ? 'None' : code === 'injury' ? 'Injury' : 'Fatality'}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="ms-field ms-transport-support">
              <span className="ms-label">Support needs</span>
              <textarea className="ms-input ms-transport-textarea" name="supportNeeds" rows={4} />
            </label>
            <label className="ms-field ms-transport-support">
              <span className="ms-label">Other comments / observation</span>
              <textarea className="ms-input ms-transport-textarea" name="otherComments" rows={4} />
            </label>
            <div className="ms-led-modal-actions">
              <button type="submit" className="ms-led-primary">
                File incident
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {detail ? (
        <Modal
          title={detail.name}
          size="setup"
          onClose={() => {
            setDetail(null);
            void loadHostels();
          }}
        >
          <form className="ms-desk-panel" onSubmit={(e) => void saveDetails(e)}>
            <h3>Hostel details</h3>
            <div className="ms-transport-route-grid">
              <TextField name="name" label="Name" defaultValue={detail.name} required readOnly={readOnly} />
              <label className="ms-field">
                <span className="ms-label">For</span>
                <select className="ms-input" name="genderFor" defaultValue={detail.genderFor} disabled={readOnly}>
                  <option value="boys">Boys</option>
                  <option value="girls">Girls</option>
                </select>
              </label>
            </div>
            {ctx?.caps.canSetup ? (
              <div className="ms-led-modal-actions">
                <button type="submit" className="ms-led-primary">
                  Save details
                </button>
              </div>
            ) : null}
          </form>

          <section className="ms-desk-panel">
            <h3>House masters</h3>
            <p className="ms-led-meta">
              A teacher, or a member of staff invited as House master. They will see this hostel’s boarders, keep its
              visitor log and decide leave-out requests.
            </p>
            {(detail.houseMasters ?? []).length === 0 ? (
              <p className="ms-led-meta">No teachers or House masters yet.</p>
            ) : (
              <ul className="ms-transport-kids">
                {(detail.houseMasters ?? []).map((m) => (
                  <li key={m.id}>
                    {m.name} · {m.contact || '—'} · {m.status}
                  </li>
                ))}
              </ul>
            )}
            {ctx?.caps.canSetup ? (
              <form className="ms-hostel-add-row" onSubmit={(e) => void addHouseMasterToDetail(e)}>
                <label className="ms-field">
                  <span className="ms-label">Search staff</span>
                  <input
                    className="ms-input"
                    value={staffQ}
                    onChange={(e) => setStaffQ(e.target.value)}
                    placeholder="Type a name"
                    autoComplete="off"
                  />
                  {staffHits.length > 0 ? (
                    <ul className="ms-led-suggest" role="listbox">
                      {staffHits.map((s) => (
                        <li key={s.accountId}>
                          <button
                            type="button"
                            onClick={() => {
                              setStaffAccountId(s.accountId);
                              setStaffQ(s.name);
                              setStaffHits([]);
                            }}
                          >
                            {s.name}
                            {s.email ? ` · ${s.email}` : ''}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </label>
                <button type="submit" className="ms-led-primary" disabled={!staffAccountId}>
                  Add
                </button>
              </form>
            ) : null}
          </section>

          {ctx?.caps.canSetup ? (
            <form className="ms-desk-panel" onSubmit={(e) => void saveFee(e)}>
              <h3>Fee per term</h3>
              <p className="ms-led-meta">
                Every boarder here is charged this each term, on their invoice, and it stays the same for later terms
                and sessions until you change it. Changing it updates the charges not yet on an invoice, for this term
                and later.
              </p>
              <div className="ms-transport-fee-row">
                <TextField
                  name="feeNaira"
                  label="Fee (₦)"
                  value={feeNaira}
                  onChange={(e) => setFeeNaira(e.target.value)}
                />
                <button type="submit" className="ms-led-primary">
                  Save fee
                </button>
              </div>
            </form>
          ) : (
            <section className="ms-desk-panel">
              <h3>Fee per term</h3>
              <p>{formatNaira(detail.amountKobo)}</p>
            </section>
          )}

          {ctx?.caps.canSetup ? (
            <form className="ms-desk-panel" onSubmit={(e) => void addRoom(e)}>
              <h3>Rooms</h3>
              <p className="ms-led-meta">
                {(detail.rooms ?? []).map((r) => `${r.name} (${r.beds} beds)`).join(', ') || 'No rooms yet.'}
              </p>
              <div className="ms-transport-route-grid">
                <TextField name="roomName" label="Room name" required />
                <TextField name="beds" label="Beds" type="number" required />
              </div>
              <button type="submit" className="ms-led-primary">
                Add room
              </button>
            </form>
          ) : (
            <section className="ms-desk-panel">
              <h3>Rooms</h3>
              <p>{(detail.rooms ?? []).map((r) => `${r.name} (${r.beds} beds)`).join(', ') || 'No rooms yet.'}</p>
            </section>
          )}

          <section className="ms-desk-panel">
            <h3>Boarders</h3>
            <div className="ms-transport-filters">
              <label className="ms-field">
                <span className="ms-label">Academic year</span>
                <select className="ms-input" value={yearId} onChange={(e) => setYearId(e.target.value)}>
                  {(ctx?.years ?? []).map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ms-field">
                <span className="ms-label">Term</span>
                <select className="ms-input" value={termId} onChange={(e) => setTermId(e.target.value)}>
                  <option value="">Choose a term</option>
                  {yearTerms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {ctx?.caps.canSetup && termId ? (
              <form className="ms-transport-assign" onSubmit={(e) => void assignBoarder(e)}>
                <label className="ms-field">
                  <span className="ms-label">Student</span>
                  <select className="ms-input" name="studentId" required>
                    <option value="">Choose a student</option>
                    {pupils
                      .filter((p) => (detail.genderFor === 'boys' ? p.gender === 'male' : p.gender === 'female'))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.admissionNumber ? ` · ${p.admissionNumber}` : ''}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="ms-field">
                  <span className="ms-label">Room</span>
                  <select className="ms-input" name="roomId" required>
                    {(detail.rooms ?? []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · {r.beds} beds
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="ms-led-primary">
                  Assign + create termly charge
                </button>
              </form>
            ) : (
              <p className="ms-led-meta">Choose a term to see who is in this hostel.</p>
            )}
          </section>

          <form className="ms-desk-panel" onSubmit={(e) => void saveCustomFields(e)}>
            <h3>Custom fields</h3>
            {customFields.map((c, i) => (
              <div key={`cf-${i}`} className="ms-transport-route-grid">
                <TextField
                  name={`cf-label-${i}`}
                  label="Label"
                  value={c.label}
                  readOnly={readOnly}
                  onChange={(e) => {
                    const next = [...customFields];
                    next[i] = { ...c, label: e.target.value };
                    setCustomFields(next);
                  }}
                />
                <TextField
                  name={`cf-value-${i}`}
                  label="Value"
                  value={c.value}
                  readOnly={readOnly}
                  onChange={(e) => {
                    const next = [...customFields];
                    next[i] = { ...c, value: e.target.value };
                    setCustomFields(next);
                  }}
                />
              </div>
            ))}
            {ctx?.caps.canSetup ? (
              <>
                <button
                  type="button"
                  className="ms-led-secondary"
                  onClick={() => setCustomFields((s) => [...s, { label: '', value: '' }])}
                >
                  Add custom field
                </button>
                <div className="ms-led-modal-actions">
                  <button type="submit" className="ms-led-primary">
                    Save custom fields
                  </button>
                </div>
              </>
            ) : null}
          </form>

          {ctx?.caps.canSetup ? (
            <button
              type="button"
              className="ms-led-secondary"
              onClick={() => {
                void browserApi(`/hostels/${detail.id}`, { method: 'DELETE' }).then(async (res) => {
                  if (!res.ok) {
                    const body = (await res.json()) as { message?: string };
                    setError(body.message ?? 'Could not delete hostel');
                    return;
                  }
                  setDetail(null);
                  setModalToast('Hostel deleted.');
                  void loadHostels();
                });
              }}
            >
              Delete this hostel
            </button>
          ) : null}
        </Modal>
      ) : null}

      <p className="ms-desk-note">Signed in roles: {roles.join(', ')}</p>
    </div>
  );
}
