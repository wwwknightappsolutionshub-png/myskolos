'use client';

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { PupilsIdQr } from '@/app/(product)/app/pupils-id/pupils-id-qr';
import { TimePickerField } from '../time-picker-field';

function Field(
  props: InputHTMLAttributes<HTMLInputElement> & { name: string; label: string; className?: string; error?: string },
) {
  return <TextField id={props.name} {...props} />;
}

function str(fd: FormData, name: string): string {
  return String(fd.get(name) ?? '').trim();
}

function validateDriverForm(fd: FormData): Record<string, string> {
  const errors: Record<string, string> = {};
  const fullName = str(fd, 'fullName');
  const email = str(fd, 'email').toLowerCase();
  const whatsapp = str(fd, 'whatsappNumber');
  const contact = str(fd, 'contactDetails');
  const license = str(fd, 'licenseNumber');
  const expiry = str(fd, 'licenseExpiry');
  const health = str(fd, 'healthConcern');
  if (!/^[\p{L}][\p{L} .'-]{1,158}$/u.test(fullName)) {
    errors.fullName = 'Enter a name using letters, spaces, hyphen or apostrophe.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    errors.email = 'Enter a valid email address.';
  }
  const phone = whatsapp.replace(/[\s()-]/g, '');
  if (!/^\+?[0-9]{8,15}$/.test(phone)) {
    errors.whatsappNumber = 'Enter a WhatsApp number using digits, with optional +.';
  }
  if (contact && /[<>\u0000-\u0008]/.test(contact)) {
    errors.contactDetails = 'Remove invalid characters from contact details.';
  }
  if (license && !/^[A-Za-z0-9][A-Za-z0-9 \/-]{0,79}$/.test(license)) {
    errors.licenseNumber = 'License number may only use letters, numbers, space, / or -.';
  }
  if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
    errors.licenseExpiry = 'Choose a valid licence expiry date.';
  }
  if (health && /[<>\u0000-\u0008]/.test(health)) {
    errors.healthConcern = 'Remove invalid characters from health concern.';
  }
  return errors;
}

type Caps = {
  admin?: boolean;
  driver?: boolean;
  coordinator?: boolean;
  formTeacher?: boolean;
  parent?: boolean;
  student?: boolean;
  accounts?: boolean;
  canSetup?: boolean;
  canFee?: boolean;
  canIncident?: boolean;
  canScan?: boolean;
  canToday?: boolean;
  canSos?: boolean;
  canOwnBio?: boolean;
};

type Ctx = {
  caps: Caps;
  sos: { adminPhoneConfigured: boolean; banner: string | null } | null;
  years: Array<{ id: string; name: string }>;
  terms: Array<{ id: string; academicYearId: string; name: string; startsOn?: string; endsOn?: string }>;
  fatalities: Array<{ code: string; label: string }>;
};

type VehicleRow = {
  id: string;
  plateNumber: string;
  seatCount: number;
  routeId: string | null;
  routeName: string | null;
  driverId: string | null;
  driverName: string | null;
  status: 'on_road' | 'off_road';
  statusLabel: string;
  lastSeenAt: string | null;
};

type DriverRow = {
  id: string;
  accountId: string;
  fullName: string;
  whatsappNumber: string | null;
  contactDetails: string;
  licenseNumber: string;
  licenseExpiry: string | null;
  healthConcern: string;
  plateNumber: string | null;
  routeId: string | null;
  routeName: string | null;
  status: 'on_road' | 'off_road';
  statusLabel: string;
  lastSeenAt: string | null;
};

type RouteRow = {
  id: string;
  name: string;
  vehicleId: string | null;
  driverId: string | null;
  pickupTime: string;
  dropoffTime: string;
  amountKobo: number;
  plateNumber: string | null;
  driverName: string | null;
  studentCount: number;
  seatCount?: number | null;
  stopCount: number;
  stops?: Array<{ id: string; name: string; sequenceNo: number; pickupTime?: string | null }>;
};

type StopDraft = { name: string; pickupTime: string };

type PupilOpt = { id: string; name: string; admissionNumber: string | null };
type Operative = { id: string; name: string; phoneE164: string };
type RouteStudent = { id: string; studentId: string; name: string; admissionNumber: string | null };

const QUEUE_KEY = 'myskolos.transport.scanQueue';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
}

function loadQueue(): Array<Record<string, string>> {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as Array<Record<string, string>>) : [];
  } catch {
    return [];
  }
}

function saveQueue(items: Array<Record<string, string>>) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
}

function formatSeen(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatNaira(kobo: number): string {
  if (!kobo) return 'Free';
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function Modal({
  title,
  onClose,
  children,
  wide,
  size,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  size?: 'bio' | 'setup';
}) {
  const extra =
    size === 'setup'
      ? ' ms-transport-modal-setup'
      : size === 'bio'
        ? ' ms-transport-modal-bio'
        : wide
          ? ' ms-transport-modal'
          : '';
  return (
    <div className="ms-led-modal-root">
      <button type="button" className="ms-led-modal-backdrop" aria-label="Close" onClick={onClose} />
      <div
        className={`ms-led-modal${extra}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="transport-modal-title"
      >
        <div className="ms-led-modal-head">
          <h2 id="transport-modal-title">{title}</h2>
          <button type="button" className="ms-led-modal-close" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="ms-led-modal-body">{children}</div>
      </div>
    </div>
  );
}

export function TransportClient({ roles }: { roles: string[] }) {
  const searchParams = useSearchParams();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [tab, setTab] = useState(searchParams.get('tab') || 'today');
  const [todayDate, setTodayDate] = useState(todayIso());
  const [todayRows, setTodayRows] = useState<
    Array<{ routeId?: string; name: string; driverName: string | null; pickupTime: string; dropoffTime: string; studentCount: number }>
  >([]);
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [incidents, setIncidents] = useState<Array<Record<string, unknown>>>([]);
  const [queueCount, setQueueCount] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [modal, setModal] = useState<null | 'vehicle' | 'driver' | 'route'>(null);
  const [routeNameError, setRouteNameError] = useState<string | null>(null);
  const [bio, setBio] = useState<DriverRow | null>(null);
  const [assignRouteId, setAssignRouteId] = useState('');
  const [assignVehicleId, setAssignVehicleId] = useState('');
  const [modalToast, setModalToast] = useState('');
  const [gateUrl, setGateUrl] = useState('');
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [routeDetail, setRouteDetail] = useState<RouteRow | null>(null);
  const [routeStops, setRouteStops] = useState<StopDraft[]>([{ name: '', pickupTime: '' }]);
  const [routeStudents, setRouteStudents] = useState<RouteStudent[]>([]);
  const [pupils, setPupils] = useState<PupilOpt[]>([]);
  const [driverErrors, setDriverErrors] = useState<Record<string, string>>({});
  const [operatives, setOperatives] = useState<Operative[]>([]);
  const [yearId, setYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [newRouteName, setNewRouteName] = useState('');
  const [feeNaira, setFeeNaira] = useState('0');
  const [fatalityCode, setFatalityCode] = useState('none');
  const [assignStudentId, setAssignStudentId] = useState('');

  useEffect(() => {
    const next = searchParams.get('tab') || 'today';
    setTab(next);
  }, [searchParams]);

  useEffect(() => {
    if (!status) return;
    const t = window.setTimeout(() => setStatus(''), 5000);
    return () => window.clearTimeout(t);
  }, [status]);

  useEffect(() => {
    if (!modalToast) return;
    const t = window.setTimeout(() => setModalToast(''), 2000);
    return () => window.clearTimeout(t);
  }, [modalToast]);

  function flashModal(message: string) {
    setModalToast(message);
  }

  useEffect(() => {
    setGateUrl(`${window.location.origin}/transport/gate`);
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await browserApi('/transport/context', { method: 'GET', csrf: false });
      if (!res.ok) {
        const body = (await res.json()) as { message?: string };
        setError(body.message ?? 'Unable to load Transport');
        return;
      }
      const next = (await res.json()) as Ctx;
      setCtx(next);
      if (!yearId && next.years[0]) setYearId(next.years[0].id);
    } catch {
      setError('Unable to load Transport');
    }
  }, [yearId]);

  useEffect(() => {
    void load();
  }, [load]);

  const yearTerms = useMemo(
    () => (ctx?.terms ?? []).filter((t) => t.academicYearId === yearId),
    [ctx, yearId],
  );

  useEffect(() => {
    if (!termId && yearTerms[0]) setTermId(yearTerms[0].id);
  }, [yearTerms, termId]);

  const flushQueue = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const items = loadQueue();
    const remain: Array<Record<string, string>> = [];
    for (const item of items) {
      const res = await browserApi('/transport/scans', {
        method: 'POST',
        body: JSON.stringify(item),
      });
      if (!res.ok) remain.push(item);
    }
    saveQueue(remain);
    setQueueCount(remain.length);
  }, []);

  useEffect(() => {
    setQueueCount(loadQueue().length);
    void flushQueue();
    window.addEventListener('online', () => void flushQueue());
    return () => window.removeEventListener('online', () => void flushQueue());
  }, [flushQueue]);

  async function loadToday() {
    const res = await browserApi(`/transport/today?date=${encodeURIComponent(todayDate)}`, {
      method: 'GET',
      csrf: false,
    });
    if (!res.ok) return;
    const body = (await res.json()) as { routes: typeof todayRows };
    setTodayRows(body.routes ?? []);
  }

  async function loadVehicles() {
    const res = await browserApi('/transport/vehicles', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { vehicles: VehicleRow[] };
    setVehicles(body.vehicles ?? []);
  }

  async function loadDrivers() {
    const res = await browserApi('/transport/drivers', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { drivers: DriverRow[] };
    setDrivers(body.drivers ?? []);
  }

  async function loadRoutes() {
    const q = termId ? `?academicTermId=${encodeURIComponent(termId)}` : '';
    const res = await browserApi(`/transport/routes${q}`, { method: 'GET', csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { routes: RouteRow[] };
    setRoutes(body.routes ?? []);
  }

  async function openRoute(id: string) {
    setTab('routes');
    setSelectedRouteId(id);
    const res = await browserApi(`/transport/routes/${id}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Unable to load route');
      return;
    }
    const body = (await res.json()) as { route: RouteRow };
    setRouteDetail(body.route);
    setRouteStops(
      (body.route.stops ?? [])
        .map((s) => ({ name: s.name, pickupTime: (s.pickupTime ?? '').slice(0, 5) }))
        .concat([{ name: '', pickupTime: '' }]),
    );
    setFeeNaira(String((body.route.amountKobo ?? 0) / 100));
    const st = await browserApi(
      `/transport/routes/${id}/students?academicYearId=${encodeURIComponent(yearId)}&academicTermId=${encodeURIComponent(termId)}`,
      { method: 'GET', csrf: false },
    );
    if (st.ok) {
      const sb = (await st.json()) as { students: RouteStudent[] };
      setRouteStudents(sb.students ?? []);
    }
  }

  async function openDriverBio(id: string) {
    const res = await browserApi(`/transport/drivers/${id}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Unable to load driver bio');
      return;
    }
    const body = (await res.json()) as { driver: DriverRow };
    setAssignRouteId('');
    setAssignVehicleId('');
    await loadRoutes();
    await loadVehicles();
    setBio(body.driver);
  }

  async function saveAssignedRoute() {
    if (!bio || !assignRouteId) return;
    const res = await browserApi(`/transport/drivers/${bio.id}/assign-route`, {
      method: 'POST',
      body: JSON.stringify({ routeId: assignRouteId }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not assign route');
      return;
    }
    const body = (await res.json()) as { driver: DriverRow };
    setBio(body.driver);
    setAssignRouteId('');
    flashModal('Route assigned.');
    void loadDrivers();
    void loadRoutes();
    void loadVehicles();
  }

  async function saveAssignedVehicle(vehicleId: string | null) {
    if (!bio) return;
    const res = await browserApi(`/transport/drivers/${bio.id}/assign-vehicle`, {
      method: 'POST',
      body: JSON.stringify({ vehicleId }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not update vehicle');
      return;
    }
    const body = (await res.json()) as { driver: DriverRow };
    setBio(body.driver);
    setAssignVehicleId('');
    flashModal(vehicleId ? 'Vehicle assigned.' : 'Vehicle unassigned.');
    void loadDrivers();
    void loadVehicles();
    void loadRoutes();
  }

  useEffect(() => {
    if (tab === 'today') void loadToday();
    if (tab === 'vehicles') void loadVehicles();
    if (tab === 'drivers') void loadDrivers();
    if (tab === 'routes') {
      void loadRoutes();
      void loadVehicles();
      void loadDrivers();
    }
    if (tab === 'incidents') {
      void browserApi('/transport/incidents', { method: 'GET', csrf: false })
        .then((r) => r.json())
        .then((b) => setIncidents(b.incidents ?? []));
    }
    if (tab === 'sos') {
      void browserApi('/transport/operatives', { method: 'GET', csrf: false })
        .then((r) => r.json())
        .then((b) => setOperatives((b.operatives ?? []) as Operative[]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, todayDate, termId]);

  useEffect(() => {
    if (!yearId || !ctx?.caps.canSetup) return;
    void browserApi(`/transport/pupils?academicYearId=${encodeURIComponent(yearId)}`, {
      method: 'GET',
      csrf: false,
    })
      .then((r) => r.json())
      .then((b) => setPupils((b.pupils ?? []) as PupilOpt[]));
  }, [yearId, ctx?.caps.canSetup]);

  const tabs = useMemo(() => {
    const c = ctx?.caps ?? {};
    const all: Array<[string, string, boolean]> = [
      ['today', 'Today list', Boolean(c.canToday)],
      ['vehicles', 'Vehicles', Boolean(c.canSetup || c.canOwnBio || c.coordinator || c.formTeacher)],
      ['drivers', 'Drivers', Boolean(c.canSetup || c.canOwnBio || c.coordinator)],
      ['routes', 'Routes', Boolean(c.canSetup || c.canToday)],
      ['scanner', 'Scanner', Boolean(c.canScan)],
      ['incidents', 'Incidents', Boolean(c.canIncident)],
      ['sos', 'SOS', Boolean(c.canSos)],
    ];
    return all.filter((t) => t[2]);
  }, [ctx]);

  async function exportToday(format: 'csv' | 'excel' | 'pdf') {
    const res = await browserApi(
      `/transport/today/export?date=${encodeURIComponent(todayDate)}&format=${format}`,
      { method: 'GET', csrf: false },
    );
    if (!res.ok) {
      setError('Export failed');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transport-today-${todayDate}.${format === 'excel' ? 'xls' : format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onVehicle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/transport/vehicles', {
      method: 'POST',
      body: JSON.stringify({
        plateNumber: fd.get('plateNumber'),
        seatCount: Number(fd.get('seatCount')),
        description: fd.get('description') || '',
        lastServicedOn: fd.get('lastServicedOn') || null,
        nextServiceOn: fd.get('nextServiceOn') || null,
      }),
    });
    const body = (await res.json()) as { message?: string; vehicle?: { id: string } };
    if (!res.ok) {
      setError(body.message ?? 'Could not save vehicle');
      return;
    }
    const file = fd.get('docs') as File | null;
    if (file && file.size > 0 && body.vehicle?.id) {
      const upload = new FormData();
      upload.append('file', file);
      await browserApi(`/transport/vehicles/${body.vehicle.id}/docs`, { method: 'POST', body: upload });
    }
    flashModal('Vehicle saved.');
    setModal(null);
    setTab('vehicles');
    void loadVehicles();
  }

  function openDriverModal() {
    setDriverErrors({});
    setModal('driver');
  }

  async function onDriver(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const fieldErrors = validateDriverForm(fd);
    setDriverErrors(fieldErrors);
    if (Object.keys(fieldErrors).length) return;
    const res = await browserApi('/transport/drivers', {
      method: 'POST',
      body: JSON.stringify({
        email: str(fd, 'email').toLowerCase(),
        fullName: str(fd, 'fullName'),
        whatsappNumber: str(fd, 'whatsappNumber'),
        contactDetails: str(fd, 'contactDetails') || undefined,
        licenseNumber: str(fd, 'licenseNumber') || undefined,
        licenseExpiry: str(fd, 'licenseExpiry') || null,
        healthConcern: str(fd, 'healthConcern') || undefined,
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string; field?: string };
      if (body.field) setDriverErrors({ [body.field]: body.message ?? 'Invalid value' });
      setError(body.message ?? 'Could not save driver');
      return;
    }
    flashModal('Driver saved as non-academic staff. Password setup link sent to email and WhatsApp.');
    setModal(null);
    setTab('drivers');
    void loadDrivers();
  }

  async function createNamedRoute(e: FormEvent) {
    e.preventDefault();
    const name = newRouteName.trim();
    if (!/^[\p{L}0-9][\p{L}0-9 .'-]{1,158}$/u.test(name)) {
      setRouteNameError('Enter a route name using letters, numbers, spaces, hyphen or apostrophe.');
      return;
    }
    setRouteNameError(null);
    const res = await browserApi('/transport/routes', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setRouteNameError(body.message ?? 'Could not save route');
      return;
    }
    const body = (await res.json()) as { route: RouteRow };
    setNewRouteName('');
    setModal(null);
    flashModal('Route created. Add vehicle, driver, fee and stops.');
    void openRoute(body.route.id);
    void loadRoutes();
  }

  async function saveRouteDetails(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!routeDetail) return;
    const fd = new FormData(e.currentTarget);
    const res = await browserApi(`/transport/routes/${routeDetail.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: fd.get('name'),
        vehicleId: fd.get('vehicleId') || null,
        driverId: fd.get('driverId') || null,
        pickupTime: String(fd.get('pickupTime') || '') || undefined,
        dropoffTime: String(fd.get('dropoffTime') || '') || undefined,
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not save route');
      return;
    }
    flashModal('Route details saved.');
    void openRoute(routeDetail.id);
    void loadRoutes();
  }

  async function saveRouteFee(e: FormEvent) {
    e.preventDefault();
    if (!routeDetail) return;
    const naira = Number(String(feeNaira).replace(/,/g, ''));
    const res = await browserApi(`/transport/routes/${routeDetail.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        amountKobo: Math.round((Number.isFinite(naira) ? naira : 0) * 100),
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not save fee');
      return;
    }
    flashModal('Route fee saved. Collect in Accounts Hub.');
    void openRoute(routeDetail.id);
    void loadRoutes();
  }

  async function saveStops() {
    if (!routeDetail) return;
    const stops = routeStops
      .map((s) => ({
        name: s.name.trim(),
        pickupTime: s.pickupTime.trim().slice(0, 5) || null,
      }))
      .filter((s) => s.name)
      .map((s) => (s.pickupTime ? s : { name: s.name }));
    const res = await browserApi(`/transport/routes/${routeDetail.id}/stops`, {
      method: 'POST',
      body: JSON.stringify({ stops }),
    });
    if (!res.ok) {
      setError('Could not save stops');
      return;
    }
    flashModal('Stops saved.');
    void openRoute(routeDetail.id);
    void loadRoutes();
  }

  function moveStop(index: number, dir: -1 | 1) {
    setRouteStops((rows) => {
      const next = [...rows];
      const j = index + dir;
      if (j < 0 || j >= next.length) return rows;
      const cur = next[index]!;
      next[index] = next[j]!;
      next[j] = cur;
      return next;
    });
  }

  async function onAssign(e: FormEvent) {
    e.preventDefault();
    if (!routeDetail || !assignStudentId) return;
    const res = await browserApi(`/transport/routes/${routeDetail.id}/students`, {
      method: 'POST',
      body: JSON.stringify({
        studentId: assignStudentId,
        academicYearId: yearId,
        academicTermId: termId,
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not assign student');
      return;
    }
    flashModal('Student assigned. Termly parent charge created in Accounts Hub.');
    setAssignStudentId('');
    void openRoute(routeDetail.id);
  }

  async function onScan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const payload = {
      qrToken: String(fd.get('qrToken')),
      scanDate: todayIso(),
      clientEventId: crypto.randomUUID(),
    };
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      saveQueue([...loadQueue(), payload]);
      setQueueCount(loadQueue().length);
      setStatus('Scan queued offline.');
      return;
    }
    const res = await browserApi('/transport/scans', { method: 'POST', body: JSON.stringify(payload) });
    const body = (await res.json()) as { message?: string; scan?: { action: string; leg: string } };
    if (!res.ok) {
      setError(body.message ?? 'Scan failed');
      return;
    }
    setStatus(`Scan ${body.scan?.action} (${body.scan?.leg}).`);
  }

  async function onIncident(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/transport/incidents', {
      method: 'POST',
      body: JSON.stringify({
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
    setStatus('Incident reported. School admin notified.');
    e.currentTarget.reset();
    setFatalityCode('none');
  }

  async function onSos() {
    let latitude: string | null = null;
    let longitude: string | null = null;
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 4000 });
      });
      latitude = String(pos.coords.latitude);
      longitude = String(pos.coords.longitude);
    } catch {
      /* send without coordinates */
    }
    const res = await browserApi('/transport/sos', {
      method: 'POST',
      body: JSON.stringify({ latitude, longitude }),
    });
    const body = (await res.json()) as { smsMessage?: string; message?: string };
    setStatus(body.smsMessage ?? body.message ?? 'SOS sent.');
  }

  async function openMaps() {
    const res = await browserApi('/transport/maps', { method: 'GET', csrf: false });
    const body = (await res.json()) as { mapsUrl?: string; message?: string };
    if (body.mapsUrl) window.open(body.mapsUrl, '_blank', 'noopener,noreferrer');
    else setError(body.message ?? 'No route for maps');
  }

  async function clock(kind: 'clock_in' | 'clock_out') {
    const res = await browserApi('/transport/drivers/me/clock', {
      method: 'POST',
      body: JSON.stringify({ kind }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Clock failed');
      return;
    }
    setStatus(kind === 'clock_in' ? 'Clocked in. Status is On road.' : 'Clocked out. Status is Off road (Parked).');
    void loadDrivers();
    void loadVehicles();
  }

  if (!ctx && !error) return <p>Loading Transport…</p>;

  return (
    <div className="ms-desk ms-house-desk">
      <div className="ms-transport-alertrow">
        <div className="ms-transport-alerts">
          {error ? <Alert tone="error">{error}</Alert> : null}
          {status ? <Alert tone="info">{status}</Alert> : null}
          {ctx?.sos?.banner ? <Alert tone="info">{ctx.sos.banner}</Alert> : null}
          {queueCount > 0 ? <Alert tone="info">{queueCount} offline scan(s) waiting to sync.</Alert> : null}
        </div>
        {ctx?.caps.canSetup ? (
          <div className="ms-transport-add">
            <button
              type="button"
              className="ms-led-primary"
              aria-expanded={addOpen}
              aria-haspopup="menu"
              onClick={() => setAddOpen((v) => !v)}
            >
              Add New
            </button>
            {addOpen ? (
              <ul className="ms-led-suggest ms-transport-add-menu" role="menu">
                <li>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddOpen(false);
                      openDriverModal();
                    }}
                  >
                    Driver
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddOpen(false);
                      setModal('vehicle');
                    }}
                  >
                    Vehicle
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddOpen(false);
                      setRouteNameError(null);
                      setNewRouteName('');
                      setModal('route');
                    }}
                  >
                    Routes
                  </button>
                </li>
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="ms-perf-pills" role="tablist" aria-label="Transport sections">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`transport-tab-${id}`}
            className={tab === id ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
            aria-selected={tab === id}
            aria-current={tab === id ? 'page' : undefined}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => {
              setTab(id);
              if (id !== 'routes') setSelectedRouteId(null);
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.set('tab', id);
                window.history.replaceState(null, '', `${url.pathname}${url.search}`);
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'today' && ctx ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <h2>Today list</h2>
            <p>Available route schedules</p>
          </header>
          <div className="ms-transport-toolbar">
            <Field
              className="ms-transport-date"
              name="date"
              label="Date"
              type="date"
              value={todayDate}
              onChange={(e) => setTodayDate(e.target.value)}
            />
            <div className="ms-transport-exports" role="group" aria-label="Today list actions">
              <button type="button" className="ms-led-secondary" onClick={() => window.print()}>
                Print
              </button>
              <button type="button" className="ms-led-secondary" onClick={() => void exportToday('csv')}>
                CSV
              </button>
              <button type="button" className="ms-led-secondary" onClick={() => void exportToday('excel')}>
                Excel
              </button>
              <button type="button" className="ms-led-secondary" onClick={() => void exportToday('pdf')}>
                PDF
              </button>
              {ctx.caps.canOwnBio ? (
                <button type="button" className="ms-led-secondary" onClick={() => void openMaps()}>
                  GPS navigator
                </button>
              ) : null}
            </div>
          </div>
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-house-table ms-house-table--today">
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Assigned driver</th>
                  <th>Times</th>
                  <th>Students</th>
                </tr>
              </thead>
              <tbody>
                {todayRows.length === 0 ? (
                  <tr>
                    <td colSpan={4}>No routes scheduled for this date.</td>
                  </tr>
                ) : (
                  todayRows.map((r) => (
                    <tr key={r.routeId ?? r.name}>
                      <td>
                        {r.routeId ? (
                          <button type="button" className="ms-transport-link" onClick={() => void openRoute(r.routeId!)}>
                            {r.name}
                          </button>
                        ) : (
                          r.name
                        )}
                      </td>
                      <td>{r.driverName ?? '—'}</td>
                      <td>
                        {r.pickupTime} / {r.dropoffTime}
                      </td>
                      <td>{r.studentCount}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'vehicles' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <h2>Vehicles</h2>
            <p>Assigned routes, drivers and last seen from clock-in or scanner</p>
          </header>
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-house-table ms-house-table--vehicles">
              <thead>
                <tr>
                  <th>Vehicle No</th>
                  <th>Assigned route</th>
                  <th>Drivers</th>
                  <th>Status</th>
                  <th>Timestamp (last seen)</th>
                </tr>
              </thead>
              <tbody>
                {vehicles.length === 0 ? (
                  <tr>
                    <td colSpan={5}>No vehicles yet.</td>
                  </tr>
                ) : (
                  vehicles.map((v) => (
                    <tr key={v.id}>
                      <td>{v.plateNumber}</td>
                      <td>
                        {v.routeId ? (
                          <button type="button" className="ms-transport-link" onClick={() => void openRoute(v.routeId!)}>
                            {v.routeName}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        {v.driverId ? (
                          <button type="button" className="ms-transport-link" onClick={() => void openDriverBio(v.driverId!)}>
                            {v.driverName}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <span className={v.status === 'on_road' ? 'ms-transport-pill ms-transport-pill--on' : 'ms-transport-pill'}>
                          {v.statusLabel}
                        </span>
                      </td>
                      <td>{formatSeen(v.lastSeenAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'drivers' ? (
        <section className="ms-desk-panel">
          <header className="ms-desk-panel-head">
            <div>
              <h2>Drivers</h2>
              <p>Assignment, on-road status and last seen</p>
            </div>
            {ctx?.caps.canOwnBio ? (
              <div className="ms-transport-exports">
                <button type="button" className="ms-led-primary" onClick={() => void clock('clock_in')}>
                  Clock in
                </button>
                <button type="button" className="ms-led-secondary" onClick={() => void clock('clock_out')}>
                  Clock out
                </button>
              </div>
            ) : null}
          </header>
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-house-table ms-house-table--drivers">
              <thead>
                <tr>
                  <th>Driver name</th>
                  <th>Vehicle No</th>
                  <th>Assigned route</th>
                  <th>Status</th>
                  <th>Timestamp (last seen)</th>
                </tr>
              </thead>
              <tbody>
                {drivers.length === 0 ? (
                  <tr>
                    <td colSpan={5}>No drivers yet.</td>
                  </tr>
                ) : (
                  drivers.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <button type="button" className="ms-transport-link" onClick={() => void openDriverBio(d.id)}>
                          {d.fullName}
                        </button>
                      </td>
                      <td>{d.plateNumber ?? '—'}</td>
                      <td>
                        {d.routeId ? (
                          <button type="button" className="ms-transport-link" onClick={() => void openRoute(d.routeId!)}>
                            {d.routeName}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <span className={d.status === 'on_road' ? 'ms-transport-pill ms-transport-pill--on' : 'ms-transport-pill'}>
                          {d.statusLabel}
                        </span>
                      </td>
                      <td>{formatSeen(d.lastSeenAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'routes' && ctx ? (
        <section className="ms-transport-routes">
          <div className="ms-transport-filters">
            <label className="ms-field">
              <span className="ms-label">Academic year</span>
              <select className="ms-input" value={yearId} onChange={(e) => setYearId(e.target.value)}>
                {ctx.years.map((y) => (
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
          <p className="ms-led-meta">Choose a term to see how full each route is.</p>
          <div className="ms-transport-cards">
            {routes.map((r) => (
              <button
                key={r.id}
                type="button"
                className="ms-transport-card"
                onClick={() => void openRoute(r.id)}
              >
                <strong>{r.name}</strong>
                <span>{formatNaira(r.amountKobo)}</span>
                <p>
                  {r.plateNumber ?? 'No vehicle yet'} · {r.driverName ?? 'No driver yet'} · {r.stopCount} stop
                  {r.stopCount === 1 ? '' : 's'}
                  {r.seatCount != null ? ` · ${r.studentCount}/${r.seatCount} seats` : ` · ${r.studentCount} rider${r.studentCount === 1 ? '' : 's'}`}
                </p>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {tab === 'scanner' ? (
        <section className="ms-desk-panel">
          <h2>Onboard / offboard scanner</h2>
          <p>Scan the student QR / ID. Works offline and syncs when the network returns.</p>
          <div className="ms-transport-scanner-grid">
            <form onSubmit={(e) => void onScan(e)} className="ms-led-dock-form">
              <Field name="qrToken" label="Student QR token" required />
              <div className="ms-led-modal-actions">
                <Button type="submit">Record scan</Button>
              </div>
            </form>
            <div className="ms-transport-gate-print">
              <h3>Gate QR</h3>
              <p className="ms-led-meta">Print or display this QR. Scanning it opens the gate sign-in form.</p>
              {gateUrl ? <PupilsIdQr value={gateUrl} size={220} title="Transport gate QR" /> : null}
              <p className="ms-led-meta">{gateUrl}</p>
              <button type="button" className="ms-led-secondary" onClick={() => window.print()}>
                Print QR
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {tab === 'incidents' ? (
        <section className="ms-desk-panel">
          <h2>Incidence reporting</h2>
          <form onSubmit={(e) => void onIncident(e)} className="ms-transport-incident">
            <Field name="title" label="Title of incident" required />
            <Field name="location" label="Location of incident" required />
            <div className="ms-transport-route-grid">
              <Field name="incidentDate" label="Date of incident" type="date" required />
              <TimePickerField id="tr-inc-time" name="incidentTime" label="Time of incident" required />
            </div>
            <fieldset className="ms-transport-fatality">
              <legend>Fatality of incident</legend>
              <div className="ms-transport-fatality-cards" role="radiogroup" aria-label="Fatality of incident">
                {(ctx?.fatalities ?? []).map((f) => (
                  <button
                    key={f.code}
                    type="button"
                    className={
                      fatalityCode === f.code
                        ? 'ms-transport-fatality-card ms-transport-fatality-card--on'
                        : 'ms-transport-fatality-card'
                    }
                    aria-pressed={fatalityCode === f.code}
                    onClick={() => setFatalityCode(f.code)}
                  >
                    <strong>{f.label}</strong>
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="ms-field ms-transport-support">
              <span className="ms-label">Support needs</span>
              <span className="ms-led-meta">Who needs help after this incident, and what should staff do.</span>
              <textarea className="ms-input ms-transport-textarea" name="supportNeeds" rows={3} />
            </label>
            <label className="ms-field ms-transport-support">
              <span className="ms-label">Other comments / observation</span>
              <textarea className="ms-input ms-transport-textarea" name="otherComments" rows={4} />
            </label>
            <div className="ms-led-modal-actions">
              <Button type="submit">File incident</Button>
            </div>
          </form>
          <ul>
            {incidents.map((i) => (
              <li key={String(i.id)}>
                {String(i.title)} · {String(i.location)} · {String(i.fatalityCode)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {tab === 'sos' ? (
        <div className="ms-transport-sos">
          <section className="ms-desk-panel">
            <h2>Security operatives</h2>
            <p className="ms-led-meta">Name and phone used for SOS SMS, kept with School setup contacts.</p>
            {operatives.length ? (
              <ul className="ms-transport-kids">
                {operatives.map((o) => (
                  <li key={o.id}>
                    {o.name} · {o.phoneE164}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No operatives yet.</p>
            )}
            {ctx?.caps.admin ? (
              <form
                className="ms-led-dock-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  const res = await browserApi('/transport/operatives', {
                    method: 'POST',
                    body: JSON.stringify({ name: fd.get('name'), phoneE164: fd.get('phoneE164') }),
                  });
                  if (!res.ok) setError('Could not save operative');
                  else {
                    setStatus('Security operative saved.');
                    e.currentTarget.reset();
                    const list = await browserApi('/transport/operatives', { method: 'GET', csrf: false });
                    if (list.ok) {
                      const body = (await list.json()) as { operatives: Operative[] };
                      setOperatives(body.operatives ?? []);
                    }
                  }
                }}
              >
                <div className="ms-transport-route-grid">
                  <Field name="name" label="Name" required />
                  <Field name="phoneE164" label="Phone" required />
                </div>
                <div className="ms-led-modal-actions">
                  <button type="submit" className="ms-led-secondary">
                    Add operative
                  </button>
                </div>
              </form>
            ) : null}
          </section>
          <section className="ms-desk-panel ms-transport-sos-send">
            <h2>SOS alert</h2>
            <p>
              Sends silently to the school owner/admin phone and security operatives, plus in-app, email and WhatsApp
              to school admin.
            </p>
            <button type="button" className="ms-led-primary" onClick={() => void onSos()}>
              Send SOS
            </button>
          </section>
        </div>
      ) : null}

      {modal === 'route' ? (
        <Modal title="Add route" onClose={() => setModal(null)}>
          <form onSubmit={(e) => void createNamedRoute(e)} className="ms-led-dock-form" noValidate>
            <p className="ms-led-meta">You add the stops, vehicle, driver and fee on the route page after this.</p>
            <Field
              name="newRouteName"
              label="Route name"
              value={newRouteName}
              onChange={(e) => {
                setNewRouteName(e.target.value);
                if (routeNameError) setRouteNameError(null);
              }}
              required
              error={routeNameError ?? undefined}
            />
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setModal(null)}>
                Cancel
              </button>
              <Button type="submit">Create route</Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {modal === 'vehicle' ? (
        <Modal title="Add vehicle" onClose={() => setModal(null)}>
          <form onSubmit={(e) => void onVehicle(e)} className="ms-led-dock-form">
            <Field name="plateNumber" label="Plate number" required />
            <Field name="seatCount" label="No of seats" type="number" required />
            <Field name="description" label="Description of vehicle" />
            <div className="ms-transport-route-grid">
              <Field name="lastServicedOn" label="Last serviced" type="date" />
              <Field name="nextServiceOn" label="Next service" type="date" />
            </div>
            <label className="ms-field">
              <span className="ms-label">Vehicle docs (PDF/JPEG/PNG, 5MB)</span>
              <input type="file" name="docs" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" />
            </label>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setModal(null)}>
                Cancel
              </button>
              <Button type="submit">Save vehicle</Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {modal === 'driver' ? (
        <Modal title="Add driver" onClose={() => setModal(null)}>
          <form onSubmit={(e) => void onDriver(e)} className="ms-led-dock-form" noValidate>
            <p className="ms-led-meta">
              Creates a driver login and a non-academic staff record. A password-setup link is sent to the email and
              WhatsApp number below.
            </p>
            <Field
              name="fullName"
              label="Full name"
              required
              autoComplete="name"
              error={driverErrors.fullName}
            />
            <Field
              name="email"
              label="Email"
              type="email"
              required
              autoComplete="email"
              error={driverErrors.email}
            />
            <Field
              name="whatsappNumber"
              label="WhatsApp number"
              required
              inputMode="tel"
              autoComplete="tel"
              error={driverErrors.whatsappNumber}
            />
            <Field
              name="contactDetails"
              label="Contact details"
              error={driverErrors.contactDetails}
            />
            <Field
              name="licenseNumber"
              label="License number"
              error={driverErrors.licenseNumber}
            />
            <Field
              name="licenseExpiry"
              label="License expiry"
              type="date"
              error={driverErrors.licenseExpiry}
            />
            <Field
              name="healthConcern"
              label="Health concern"
              error={driverErrors.healthConcern}
            />
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setModal(null)}>
                Cancel
              </button>
              <Button type="submit">Save driver</Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {selectedRouteId && routeDetail && ctx ? (
        <Modal
          title={routeDetail.name}
          onClose={() => {
            setSelectedRouteId(null);
            setRouteDetail(null);
          }}
          size="setup"
        >
          <p className="ms-led-meta">
            {formatNaira(routeDetail.amountKobo)} · {routeDetail.plateNumber ?? 'no vehicle yet'} ·{' '}
            {routeDetail.driverName ?? 'no driver yet'}
          </p>
          {ctx.caps.canSetup ? (
            <form className="ms-desk-panel" onSubmit={(e) => void saveRouteDetails(e)}>
              <h3>Route details</h3>
              <div className="ms-transport-route-grid ms-transport-route-grid--details">
                <Field name="name" label="Name" defaultValue={routeDetail.name} required />
                <label className="ms-field">
                  <span className="ms-label">Vehicle</span>
                  <select className="ms-input" name="vehicleId" defaultValue={routeDetail.vehicleId ?? ''}>
                    <option value="">No vehicle</option>
                    {vehicles
                      .filter((v) => !v.routeId || v.id === routeDetail.vehicleId)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plateNumber}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="ms-field">
                  <span className="ms-label">Driver</span>
                  <select className="ms-input" name="driverId" defaultValue={routeDetail.driverId ?? ''}>
                    <option value="">No driver</option>
                    {drivers
                      .filter((d) => !d.routeId || d.id === routeDetail.driverId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullName}
                        </option>
                      ))}
                  </select>
                </label>
                <Field name="pickupTime" label="Pickup time" defaultValue={routeDetail.pickupTime} />
                <Field name="dropoffTime" label="Drop-off time" defaultValue={routeDetail.dropoffTime} />
              </div>
              <p className="ms-led-meta">The vehicle’s seats are the route’s limit.</p>
              <div className="ms-led-modal-actions">
                <button type="submit" className="ms-led-primary">
                  Save details
                </button>
              </div>
            </form>
          ) : (
            <section className="ms-desk-panel">
              <h3>Route schedule</h3>
              <p>
                Pickup {routeDetail.pickupTime} · Drop-off {routeDetail.dropoffTime}
              </p>
            </section>
          )}

          {ctx.caps.canSetup || ctx.caps.canFee ? (
            <form className="ms-desk-panel" onSubmit={(e) => void saveRouteFee(e)}>
              <h3>Fee per term</h3>
              <p className="ms-led-meta">
                Every child on this route is charged this each term in Accounts Hub. Changing it updates this
                route’s catalog amount.
              </p>
              <div className="ms-transport-fee-row">
                <Field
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
          ) : null}

          <section className="ms-desk-panel">
            <h3>Stops, in pickup order</h3>
            {ctx.caps.canSetup ? (
              <>
                <ol className="ms-transport-stops">
                  {routeStops.map((stop, i) => (
                    <li key={`stop-${i}`} className="ms-transport-stop-row">
                      <input
                        className="ms-input"
                        value={stop.name}
                        placeholder="Pickup area name"
                        aria-label={`Stop ${i + 1} name`}
                        onChange={(e) => {
                          const next = [...routeStops];
                          next[i] = { ...stop, name: e.target.value };
                          setRouteStops(next);
                        }}
                      />
                      <input
                        className="ms-input"
                        type="time"
                        value={stop.pickupTime}
                        aria-label={`Stop ${i + 1} time`}
                        onChange={(e) => {
                          const next = [...routeStops];
                          next[i] = { ...stop, pickupTime: e.target.value };
                          setRouteStops(next);
                        }}
                      />
                      <div className="ms-transport-stop-move">
                        <button
                          type="button"
                          className="ms-led-secondary"
                          aria-label={`Move stop ${i + 1} up`}
                          disabled={i === 0}
                          onClick={() => moveStop(i, -1)}
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          className="ms-led-secondary"
                          aria-label={`Move stop ${i + 1} down`}
                          disabled={i === routeStops.length - 1}
                          onClick={() => moveStop(i, 1)}
                        >
                          Down
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="ms-transport-exports">
                  <button
                    type="button"
                    className="ms-led-secondary"
                    onClick={() => setRouteStops((s) => [...s, { name: '', pickupTime: '' }])}
                  >
                    Add a stop
                  </button>
                  <button type="button" className="ms-led-primary" onClick={() => void saveStops()}>
                    Save stops
                  </button>
                </div>
              </>
            ) : (
              <p>{(routeDetail.stops ?? []).map((s) => s.name).join(' → ') || 'No stops yet.'}</p>
            )}
          </section>

          <section className="ms-desk-panel">
            <h3>Children on this route</h3>
            <div className="ms-transport-filters">
              <label className="ms-field">
                <span className="ms-label">Academic year</span>
                <select className="ms-input" value={yearId} onChange={(e) => setYearId(e.target.value)}>
                  {ctx.years.map((y) => (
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
            {ctx.caps.canSetup && termId ? (
              <form className="ms-transport-assign" onSubmit={(e) => void onAssign(e)}>
                <label className="ms-field">
                  <span className="ms-label">Student</span>
                  <select
                    className="ms-input"
                    value={assignStudentId}
                    onChange={(e) => setAssignStudentId(e.target.value)}
                    required
                  >
                    <option value="">Choose a student</option>
                    {pupils.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.admissionNumber ? ` · ${p.admissionNumber}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="ms-led-primary">
                  Assign + create termly charge
                </button>
              </form>
            ) : (
              <p className="ms-led-meta">Choose a term to see who is on this route.</p>
            )}
            <ul className="ms-transport-kids">
              {routeStudents.map((s) => (
                <li key={s.id}>
                  {s.name}
                  {s.admissionNumber ? ` · ${s.admissionNumber}` : ''}
                </li>
              ))}
            </ul>
          </section>
        </Modal>
      ) : null}

      {bio ? (
        <Modal title="Driver bio" onClose={() => setBio(null)} size="bio">
          <dl className="ms-ov-email ms-transport-bio-dl">
            <div>
              <dt>Name</dt>
              <dd>{bio.fullName}</dd>
            </div>
            <div>
              <dt>Vehicle</dt>
              <dd>{bio.plateNumber ?? '—'}</dd>
            </div>
            <div>
              <dt>Route</dt>
              <dd>
                {bio.routeId ? (
                  <button
                    type="button"
                    className="ms-transport-link"
                    onClick={() => {
                      setBio(null);
                      void openRoute(bio.routeId!);
                    }}
                  >
                    {bio.routeName}
                  </button>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt>Licence</dt>
              <dd>
                {bio.licenseNumber || '—'}
                {bio.licenseExpiry ? ` · expires ${bio.licenseExpiry}` : ''}
              </dd>
            </div>
            <div>
              <dt>WhatsApp</dt>
              <dd>{bio.whatsappNumber ?? '—'}</dd>
            </div>
            <div>
              <dt>Contact</dt>
              <dd>{bio.contactDetails || '—'}</dd>
            </div>
            <div>
              <dt>Health</dt>
              <dd>{bio.healthConcern || '—'}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{bio.statusLabel}</dd>
            </div>
            <div>
              <dt>Last seen</dt>
              <dd>{formatSeen(bio.lastSeenAt)}</dd>
            </div>
          </dl>
          {ctx?.caps.canSetup ? (
            <div className="ms-transport-assign-route">
              {!bio.routeId ? (
                <>
                  <label className="ms-field">
                    <span className="ms-label">Assign route</span>
                    <select
                      className="ms-input"
                      value={assignRouteId}
                      onChange={(e) => setAssignRouteId(e.target.value)}
                    >
                      <option value="">Unassigned routes</option>
                      {routes
                        .filter((r) => !r.driverId)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="ms-led-primary"
                    disabled={!assignRouteId}
                    onClick={() => void saveAssignedRoute()}
                  >
                    Save
                  </button>
                </>
              ) : null}
              {bio.routeId ? (
                <>
                  <label className="ms-field">
                    <span className="ms-label">{bio.plateNumber ? 'Change vehicle' : 'Add vehicle'}</span>
                    <select
                      className="ms-input"
                      value={assignVehicleId}
                      onChange={(e) => setAssignVehicleId(e.target.value)}
                    >
                      <option value="">Unassigned vehicles</option>
                      {vehicles
                        .filter((v) => !v.routeId || v.routeId === bio.routeId)
                        .map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.plateNumber}
                          </option>
                        ))}
                    </select>
                  </label>
                  <div className="ms-transport-exports">
                    <button
                      type="button"
                      className="ms-led-primary"
                      disabled={!assignVehicleId}
                      onClick={() => void saveAssignedVehicle(assignVehicleId)}
                    >
                      Save vehicle
                    </button>
                    {bio.plateNumber ? (
                      <button
                        type="button"
                        className="ms-led-secondary"
                        onClick={() => void saveAssignedVehicle(null)}
                      >
                        Unassign vehicle
                      </button>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </Modal>
      ) : null}

      <p className="ms-desk-note">Signed in roles: {roles.join(', ')}</p>
      {modalToast ? (
        <div className="ms-transport-toast-full" role="status" aria-live="polite">
          <p>{modalToast}</p>
        </div>
      ) : null}
    </div>
  );
}
