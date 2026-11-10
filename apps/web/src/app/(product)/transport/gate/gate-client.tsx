'use client';

import { FormEvent, useState } from 'react';
import { browserApi } from '@/lib/browser-api';

type Role = 'driver' | 'bus_coordinator' | 'parent';
type Step =
  | 'role'
  | 'staffId'
  | 'staffWelcome'
  | 'parentName'
  | 'parentStatus'
  | 'door'
  | 'dashboard'
  | 'unknown'
  | 'done';

type TodayRow = {
  routeId: string;
  name: string;
  driverName: string | null;
  pickupTime: string;
  dropoffTime: string;
  studentCount: number;
};

export function TransportGateClient() {
  const [step, setStep] = useState<Step>('role');
  const [role, setRole] = useState<Role | null>(null);
  const [token, setToken] = useState('');
  const [staffName, setStaffName] = useState('');
  const [signedInToday, setSignedInToday] = useState(false);
  const [studentName, setStudentName] = useState('');
  const [studentAction, setStudentAction] = useState<'onboard' | 'offboard'>('onboard');
  const [doorKind, setDoorKind] = useState<'open' | 'close'>('open');
  const [doorCopy, setDoorCopy] = useState('');
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [today, setToday] = useState<TodayRow[]>([]);
  const [busy, setBusy] = useState(false);

  function unknown() {
    setStep('unknown');
  }

  async function pickRole(next: Role) {
    setRole(next);
    setError('');
    if (next === 'parent') {
      setBusy(true);
      const res = await browserApi('/transport/gate/identify', {
        method: 'POST',
        body: JSON.stringify({ kind: 'parent' }),
      });
      setBusy(false);
      if (!res.ok) {
        unknown();
        return;
      }
      const body = (await res.json()) as { token: string };
      setToken(body.token);
      setStep('parentName');
      return;
    }
    setStep('staffId');
  }

  async function submitStaffId(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!role || role === 'parent') return;
    const fd = new FormData(e.currentTarget);
    const uin = String(fd.get('uin') ?? '').trim();
    const phone = String(fd.get('phone') ?? '').trim();
    if (!uin && !phone) {
      setError('Enter your UIN or phone number.');
      return;
    }
    setBusy(true);
    setError('');
    const res = await browserApi('/transport/gate/identify', {
      method: 'POST',
      body: JSON.stringify({ kind: role, ...(uin ? { uin } : {}), ...(phone ? { phone } : {}) }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json()) as { code?: string };
      if (body.code === 'GATE_UNKNOWN') {
        unknown();
        return;
      }
      setError('Could not verify those details.');
      return;
    }
    const body = (await res.json()) as {
      token: string;
      displayName: string;
      signedInToday: boolean;
    };
    setToken(body.token);
    setStaffName(body.displayName);
    setSignedInToday(body.signedInToday);
    setStep('staffWelcome');
  }

  function showDoor(kind: 'open' | 'close', copy: string, next: Step, nextToast = '') {
    setDoorKind(kind);
    setDoorCopy(copy);
    setToast(nextToast);
    setStep('door');
    window.setTimeout(() => {
      setStep(next);
    }, 2200);
  }

  async function clock(kind: 'clock_in' | 'clock_out') {
    setBusy(true);
    const res = await browserApi('/transport/gate/clock', {
      method: 'POST',
      body: JSON.stringify({ token, kind }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json()) as { code?: string };
      if (body.code === 'GATE_UNKNOWN') {
        unknown();
        return;
      }
      setError('Could not record sign-in.');
      return;
    }
    const body = (await res.json()) as { displayName: string; today: TodayRow[] };
    setToday(body.today ?? []);
    if (kind === 'clock_out') {
      showDoor(
        'close',
        `Thank you ${body.displayName} for signing out, See you next time !`,
        'done',
        `Thank you ${body.displayName} for signing out, See you next time !`,
      );
      return;
    }
    showDoor('open', 'Now you are in', 'dashboard');
  }

  async function submitStudentName(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get('studentName') ?? '').trim();
    if (name.length < 2) {
      setError('Enter the student’s name.');
      return;
    }
    setStudentName(name);
    setError('');
    setStep('parentStatus');
  }

  async function submitStudentStatus(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await browserApi('/transport/gate/student', {
      method: 'POST',
      body: JSON.stringify({ token, studentName, action: studentAction }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json()) as { code?: string };
      if (body.code === 'GATE_UNKNOWN') {
        unknown();
        return;
      }
      setError('Could not record that status.');
      return;
    }
    const body = (await res.json()) as { studentName: string; action: string };
    showDoor(
      body.action === 'onboard' ? 'open' : 'close',
      `See you next time ${body.studentName}`,
      'done',
    );
  }

  return (
    <main className="ms-gate">
      <div className={`ms-gate-slide ms-gate-slide--${step}`}>
        {step === 'role' ? (
          <section className="ms-gate-card">
            <h1>Please help me identify you</h1>
            <p>Are you a:</p>
            <div className="ms-gate-choices">
              <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void pickRole('driver')}>
                Driver
              </button>
              <button
                type="button"
                className="ms-led-primary"
                disabled={busy}
                onClick={() => void pickRole('bus_coordinator')}
              >
                Bus Coordinator
              </button>
              <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void pickRole('parent')}>
                Parent/Guardian
              </button>
            </div>
          </section>
        ) : null}

        {step === 'staffId' ? (
          <section className="ms-gate-card">
            <h1>Kindly provide your UIN or phone number</h1>
            <p>Unique Identification Number or phone number.</p>
            <form onSubmit={(e) => void submitStaffId(e)} className="ms-gate-form">
              <label className="ms-field">
                <span className="ms-label">UIN</span>
                <input className="ms-input" name="uin" autoComplete="off" />
              </label>
              <label className="ms-field">
                <span className="ms-label">Phone number</span>
                <input className="ms-input" name="phone" inputMode="tel" autoComplete="tel" />
              </label>
              {error ? <p className="ms-gate-error">{error}</p> : null}
              <button type="submit" className="ms-led-primary" disabled={busy}>
                Next
              </button>
            </form>
          </section>
        ) : null}

        {step === 'staffWelcome' ? (
          <section className="ms-gate-card">
            <h1>Welcome {staffName}</h1>
            <p>What would you like to do:</p>
            {error ? <p className="ms-gate-error">{error}</p> : null}
            <div className="ms-gate-choices">
              {signedInToday ? (
                <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void clock('clock_out')}>
                  Sign-Out
                </button>
              ) : (
                <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void clock('clock_in')}>
                  Sign-in
                </button>
              )}
            </div>
          </section>
        ) : null}

        {step === 'parentName' ? (
          <section className="ms-gate-card">
            <h1>Student’s name</h1>
            <form onSubmit={(e) => void submitStudentName(e)} className="ms-gate-form">
              <label className="ms-field">
                <span className="ms-label">Student name</span>
                <input className="ms-input" name="studentName" required autoComplete="off" />
              </label>
              {error ? <p className="ms-gate-error">{error}</p> : null}
              <button type="submit" className="ms-led-primary">
                Next
              </button>
            </form>
          </section>
        ) : null}

        {step === 'parentStatus' ? (
          <section className="ms-gate-card">
            <h1>Student’s Status</h1>
            <p>What is “{studentName}” doing now</p>
            <form onSubmit={(e) => void submitStudentStatus(e)} className="ms-gate-form">
              <div className="ms-gate-choices">
                <button
                  type="button"
                  className={studentAction === 'onboard' ? 'ms-led-primary' : 'ms-led-secondary'}
                  onClick={() => setStudentAction('onboard')}
                >
                  On boarding
                </button>
                <button
                  type="button"
                  className={studentAction === 'offboard' ? 'ms-led-primary' : 'ms-led-secondary'}
                  onClick={() => setStudentAction('offboard')}
                >
                  Off Boarding
                </button>
              </div>
              {error ? <p className="ms-gate-error">{error}</p> : null}
              <button type="submit" className="ms-led-primary" disabled={busy}>
                Submit
              </button>
            </form>
          </section>
        ) : null}

        {step === 'door' ? (
          <section className="ms-gate-card ms-gate-door-wrap" aria-live="polite">
            <div className={doorKind === 'open' ? 'ms-gate-door ms-gate-door--open' : 'ms-gate-door ms-gate-door--close'}>
              <span className="ms-gate-door-leaf" />
              <span className="ms-gate-door-leaf" />
            </div>
            <h1>{doorKind === 'open' ? 'Open Door' : 'Door Closing'}</h1>
            <p>{doorCopy}</p>
            {toast ? <p className="ms-gate-toast">{toast}</p> : null}
          </section>
        ) : null}

        {step === 'dashboard' ? (
          <section className="ms-gate-card">
            <h1>Now you are in</h1>
            <p>Welcome {staffName}</p>
            <ul className="ms-gate-today">
              {today.map((r) => (
                <li key={r.routeId}>
                  <strong>{r.name}</strong>
                  <span>
                    {r.pickupTime}–{r.dropoffTime} · {r.studentCount} children
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {step === 'unknown' ? (
          <section className="ms-gate-unknown" role="alert">
            <h1>Oooops, you are not yet our team member</h1>
            <p>If you want to join us, contact the front office</p>
          </section>
        ) : null}

        {step === 'done' ? (
          <section className="ms-gate-card">
            <p>{doorCopy}</p>
          </section>
        ) : null}
      </div>
    </main>
  );
}
