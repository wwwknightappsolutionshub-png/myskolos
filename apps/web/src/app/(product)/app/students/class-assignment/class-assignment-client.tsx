'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Row = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  gradeName: string | null;
  className: string | null;
  assigned: boolean;
};

export function ClassAssignmentClient() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await browserApi('/students/class-assignment', { method: 'GET', csrf: false });
      const body = (await res.json().catch(() => ({}))) as { rows?: Row[]; message?: string };
      if (!res.ok) {
        setError(body.message ?? 'Class assignment is not available for this account.');
        return;
      }
      setRows(body.rows ?? []);
    })();
  }, []);

  return (
    <>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <button type="button" className="ms-led-primary" onClick={() => window.print()}>
        Print
      </button>
      <table className="ms-plat-table">
        <thead>
          <tr>
            <th>Admission no.</th>
            <th>Pupil</th>
            <th>Year</th>
            <th>Class</th>
            <th>Assigned</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.studentId}>
              <td>{row.admissionNumber}</td>
              <td>
                {row.givenName} {row.familyName}
              </td>
              <td>{row.gradeName ?? '—'}</td>
              <td>{row.className ?? '—'}</td>
              <td>{row.assigned ? 'Assigned' : 'Not assigned'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}