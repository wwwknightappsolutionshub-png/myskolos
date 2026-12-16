'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard } from '../ctrl-kit';

type AuditEvent = {
  id: string;
  occurredAt: string;
  actorName: string | null;
  action: string;
  entityType: string;
  summary: string;
  clientIp: string | null;
};

export function SchoolAuditLog() {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const limit = 50;

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setError(null);
    void (async () => {
      const res = await browserApi(
        `/school/control-centre/audit-events?limit=${limit}&offset=${offset}`,
        { method: 'GET', csrf: false },
      );
      const body = (await res.json().catch(() => ({}))) as {
        events?: AuditEvent[];
        message?: string;
      };
      if (cancelled) return;
      if (!res.ok || !body.events) {
        setEvents([]);
        setError(body.message ?? 'The audit log could not be loaded.');
      } else {
        setEvents(body.events);
      }
      setBusy(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [offset]);

  return (
    <CtrlCard>
      <strong>Audit log</strong>
      <p className="ms-ccpg-muted">
        Actions recorded for this school. An older row has no IP address until it was captured on a new request.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="ms-plat-table-wrap">
        <table className="ms-plat-table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Who</th>
              <th scope="col">Action</th>
              <th scope="col">Summary</th>
              <th scope="col">IP address</th>
            </tr>
          </thead>
          <tbody>
            {events === null || busy ? (
              <tr>
                <td colSpan={5}>Loading the audit log…</td>
              </tr>
            ) : events.length === 0 ? (
              <tr>
                <td colSpan={5}>No audit events yet.</td>
              </tr>
            ) : (
              events.map((event) => (
                <tr key={event.id}>
                  <td>{new Date(event.occurredAt).toLocaleString()}</td>
                  <td>{event.actorName ?? 'Unknown account'}</td>
                  <td>{event.action}</td>
                  <td>{event.summary}</td>
                  <td>{event.clientIp ?? 'Not recorded'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="ms-staff-actions">
        <button type="button" className="ms-cc-page-btn" disabled={busy || offset === 0} onClick={() => setOffset((n) => Math.max(0, n - limit))}>
          Previous
        </button>
        <button
          type="button"
          className="ms-cc-page-btn"
          disabled={busy || (events !== null && events.length < limit)}
          onClick={() => setOffset((n) => n + limit)}
        >
          Next
        </button>
      </div>
    </CtrlCard>
  );
}
