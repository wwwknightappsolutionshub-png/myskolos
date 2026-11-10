'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type ScanCard = {
  schoolName: string;
  schoolPhone: string | null;
  staffId: string;
  givenName: string;
  familyName: string;
  staffNumber: string;
  roleLabel: string;
  academicYearName: string;
  cardNumber: string;
  photoDocumentId: string | null;
  attendance: {
    date: string;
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

export function StaffIdScanClient({ token }: { token: string }) {
  const [card, setCard] = useState<ScanCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await browserApi(`/staff-id/scan/${encodeURIComponent(token)}`, {
        method: 'GET',
        csrf: false,
      });
      if (res.status === 404) {
        setError('This staff ID card could not be found, has expired, or is no longer valid.');
        setCard(null);
        return;
      }
      if (!res.ok) {
        setError('Unable to verify this staff ID card.');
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
      const res = await browserApi(`/staff-id/scan/${encodeURIComponent(token)}/attendance`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
        setError(body?.message ?? 'Clock failed.');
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

  const name = card ? `${card.givenName} ${card.familyName}`.trim() : '';

  return (
    <main className="ms-id-scan">
      <div className="ms-id-scan-card">
        <p className="ms-id-scan-kicker">Staff ID verification</p>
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
                <dt>Staff no.</dt>
                <dd>{card.staffNumber}</dd>
              </div>
              <div>
                <dt>Role</dt>
                <dd>{card.roleLabel}</dd>
              </div>
              <div>
                <dt>Session</dt>
                <dd>{card.academicYearName}</dd>
              </div>
              <div>
                <dt>Card no.</dt>
                <dd>{card.cardNumber || '—'}</dd>
              </div>
            </dl>

            <section className="ms-id-scan-att" aria-label="Today clock">
              <h2>Today ({card.attendance.date})</h2>
              <p>Clock in: {formatStamp(card.attendance.clockedInAt)}</p>
              <p>Clock out: {formatStamp(card.attendance.clockedOutAt)}</p>
            </section>

            {card.viewer.canClockAttendance ? (
              <div className="ms-id-scan-actions">
                <p className="ms-id-scan-muted">
                  Signed in as {card.viewer.displayName ?? 'staff'} — clock this card for today.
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
                You are signed in, but only a school administrator or this staff member can clock
                this card.
              </p>
            ) : (
              <p className="ms-id-scan-muted">
                Sign in as this staff member or a school administrator to clock in or out.
              </p>
            )}
          </>
        ) : null}
      </div>
    </main>
  );
}
