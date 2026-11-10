'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type ScanCard = {
  schoolName: string;
  schoolPhone: string | null;
  studentId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  admissionNumber: string;
  dateOfBirth: string;
  className: string;
  academicYearName: string;
  cardNumber: string;
  photoDocumentId: string | null;
  attendance: {
    date: string;
    status: string | null;
    clockedInAt: string | null;
    clockedOutAt: string | null;
  };
  viewer: {
    authenticated: boolean;
    canClockAttendance: boolean;
    displayName: string | null;
  };
};

function formatStamp(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function IdScanClient({ token }: { token: string }) {
  const [card, setCard] = useState<ScanCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await browserApi(`/pupils-id/scan/${encodeURIComponent(token)}`, {
        method: 'GET',
        csrf: false,
      });
      if (res.status === 404) {
        setError('This ID card could not be found or is no longer valid.');
        setCard(null);
        return;
      }
      if (!res.ok) {
        setError('Unable to verify this pupil ID card.');
        setCard(null);
        return;
      }
      const data = (await res.json()) as { card: ScanCard };
      setCard(data.card);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function clock(action: 'in' | 'out') {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/pupils-id/scan/${encodeURIComponent(token)}/attendance`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
        setError(body?.message ?? 'Attendance clock failed.');
        return;
      }
      const data = (await res.json()) as {
        action: string;
        clockedInAt: string;
        clockedOutAt: string | null;
      };
      setMessage(
        data.action === 'in'
          ? `Clocked in at ${formatStamp(data.clockedInAt)}`
          : `Clocked out at ${formatStamp(data.clockedOutAt)}`,
      );
      await load();
    } finally {
      setBusy(false);
    }
  }

  const name = card
    ? card.preferredName?.trim()
      ? `${card.preferredName} ${card.familyName}`
      : `${card.givenName} ${card.familyName}`
    : '';

  return (
    <main className="ms-id-scan">
      <div className="ms-id-scan-card">
        <p className="ms-id-scan-kicker">Pupil ID verification</p>
        {loading ? <p className="ms-id-scan-muted">Checking card…</p> : null}
        {error ? (
          <Alert tone="error" role="alert">
            {error}
          </Alert>
        ) : null}
        {message ? <Alert role="status">{message}</Alert> : null}

        {card ? (
          <>
            <h1 className="ms-id-scan-name">{name}</h1>
            <p className="ms-id-scan-school">{card.schoolName}</p>
            <dl className="ms-id-scan-dl">
              <div>
                <dt>Admission #</dt>
                <dd>{card.admissionNumber}</dd>
              </div>
              <div>
                <dt>Class</dt>
                <dd>{card.className}</dd>
              </div>
              <div>
                <dt>Session</dt>
                <dd>{card.academicYearName}</dd>
              </div>
              <div>
                <dt>Card no.</dt>
                <dd>{card.cardNumber || '—'}</dd>
              </div>
              <div>
                <dt>Date of birth</dt>
                <dd>{card.dateOfBirth}</dd>
              </div>
            </dl>

            <section className="ms-id-scan-att" aria-label="Today attendance">
              <h2>Today ({card.attendance.date})</h2>
              <p>
                Status: <strong>{card.attendance.status ?? 'Not marked'}</strong>
              </p>
              <p>Clock in: {formatStamp(card.attendance.clockedInAt)}</p>
              <p>Clock out: {formatStamp(card.attendance.clockedOutAt)}</p>
            </section>

            {card.viewer.canClockAttendance ? (
              <div className="ms-id-scan-actions">
                <p className="ms-id-scan-muted">
                  Signed in as {card.viewer.displayName ?? 'form teacher'} — clock daily attendance
                  for this pupil.
                </p>
                <div className="ms-id-scan-btns">
                  <Button
                    type="button"
                    disabled={busy || Boolean(card.attendance.clockedInAt)}
                    onClick={() => void clock('in')}
                  >
                    Clock in
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={
                      busy || !card.attendance.clockedInAt || Boolean(card.attendance.clockedOutAt)
                    }
                    onClick={() => void clock('out')}
                  >
                    Clock out
                  </Button>
                </div>
              </div>
            ) : card.viewer.authenticated ? (
              <p className="ms-id-scan-muted">
                You are signed in, but only the assigned form teacher (or school admin) can clock
                attendance for this class.
              </p>
            ) : (
              <p className="ms-id-scan-muted">
                Sign in as the assigned class teacher to clock this pupil in or out for today.
              </p>
            )}
          </>
        ) : null}
      </div>
    </main>
  );
}
