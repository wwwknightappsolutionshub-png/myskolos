'use client';

import React, { useMemo, useState } from 'react';

type Row = { id: number; name: string; ca: string; exam: string };

const gradeFromRoundedTotal = (rounded: number, scale: string) => {
  if (scale === 'strict') {
    if (rounded >= 75) return 'A';
    if (rounded >= 65) return 'B';
    if (rounded >= 50) return 'C';
    if (rounded >= 45) return 'D';
    if (rounded >= 40) return 'E';
    return 'F';
  }
  if (rounded >= 70) return 'A';
  if (rounded >= 60) return 'B';
  if (rounded >= 50) return 'C';
  if (rounded >= 45) return 'D';
  if (rounded >= 40) return 'E';
  return 'F';
};

const assignCompetitionPositions = <T extends { rounded: number; position?: number }>(rows: T[]) => {
  const sorted = [...rows].sort((a, b) => b.rounded - a.rounded);
  let rank = 1;
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i].rounded < sorted[i - 1].rounded) rank = i + 1;
    sorted[i].position = rank;
  }
  return sorted;
};

let nextId = 1;

export function ResultsTool() {
  const [rows, setRows] = useState<Row[]>([
    { id: nextId++, name: 'Ada Okonkwo', ca: '28', exam: '52' },
    { id: nextId++, name: 'Emeka Bello', ca: '30', exam: '48' },
    { id: nextId++, name: 'Fatima Yusuf', ca: '28', exam: '52' },
    { id: nextId++, name: '', ca: '', exam: '' },
  ]);
  const [caWeight, setCaWeight] = useState(40);
  const [scale, setScale] = useState('common');
  const [paste, setPaste] = useState('');
  const [status, setStatus] = useState('');
  const examWeight = 100 - caWeight;

  const computed = useMemo(() => {
    const parsed = rows.map((row) => {
      const ca = row.ca.trim() === '' ? null : Number(row.ca);
      const exam = row.exam.trim() === '' ? null : Number(row.exam);
      const complete = ca !== null && exam !== null && Number.isFinite(ca) && Number.isFinite(exam);
      const over = complete && (ca! > caWeight || exam! > examWeight || ca! < 0 || exam! < 0);
      const total = complete ? (ca! / caWeight) * caWeight + (exam! / examWeight) * examWeight : null;
      // Weighted: ca is already out of caWeight, exam out of examWeight → sum is /100
      const score = complete ? ca! + exam! : null;
      const rounded = score === null ? null : Math.round(score);
      return {
        ...row,
        complete: Boolean(complete && !over),
        over: Boolean(over),
        total: score,
        rounded,
        grade: rounded === null ? 'n/a' : gradeFromRoundedTotal(rounded, scale),
        position: 0,
      };
    });
    const ranked = assignCompetitionPositions(
      parsed.filter((r) => r.complete && r.rounded !== null).map((r) => ({ ...r, rounded: r.rounded as number })),
    );
    const byId = new Map(ranked.map((r) => [r.id, r.position]));
    return parsed.map((r) => ({ ...r, position: byId.get(r.id) || null }));
  }, [rows, caWeight, examWeight, scale]);

  const stats = useMemo(() => {
    const scores = computed.filter((r) => r.complete && r.rounded !== null).map((r) => r.rounded as number);
    if (!scores.length) return { avg: 'n/a', high: 'n/a', low: 'n/a' };
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    return {
      avg: avg.toFixed(1),
      high: String(Math.max(...scores)),
      low: String(Math.min(...scores)),
    };
  }, [computed]);

  const updateRow = (id: number, patch: Partial<Row>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const downloadCsv = () => {
    const ready = computed.filter((r) => r.complete);
    if (!ready.length) {
      setStatus('Enter at least one complete CA and exam row before downloading.');
      return;
    }
    const lines = [
      `Name,CA (/${caWeight}),Exam (/${examWeight}),Total,Grade,Position`,
      ...ready.map(
        (row) =>
          `"${(row.name || 'Unnamed').replaceAll('"', '""')}",${row.ca},${row.exam},${row.total},${row.grade},${row.position}`,
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'myskolos-result-calculator.csv';
    a.click();
    URL.revokeObjectURL(url);
    setStatus('CSV downloaded from this browser only.');
  };

  return (
    <section className="band tools-section">
      <div className="band-inner tool-panel">
        <div className="tool-controls">
          <label>
            CA weight
            <select value={caWeight} onChange={(e) => setCaWeight(Number(e.target.value))}>
              <option value={30}>30 / 70</option>
              <option value={40}>40 / 60</option>
              <option value={50}>50 / 50</option>
            </select>
          </label>
          <label>
            Grade scale
            <select value={scale} onChange={(e) => setScale(e.target.value)}>
              <option value="common">Common (A from 70)</option>
              <option value="strict">Strict (A from 75)</option>
            </select>
          </label>
        </div>
        <div className="tool-stats">
          <p>
            Avg <strong>{stats.avg}</strong>
          </p>
          <p>
            High <strong>{stats.high}</strong>
          </p>
          <p>
            Low <strong>{stats.low}</strong>
          </p>
        </div>
        <div className="tool-table-wrap">
          <table className="tool-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>CA ({caWeight})</th>
                <th>Exam ({examWeight})</th>
                <th>Total</th>
                <th>Grade</th>
                <th>Pos</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {computed.map((row) => (
                <tr key={row.id}>
                  <td>
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) => updateRow(row.id, { name: e.target.value })}
                      placeholder="Student"
                      autoComplete="off"
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      max={caWeight}
                      step="0.01"
                      value={row.ca}
                      onChange={(e) => updateRow(row.id, { ca: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      max={examWeight}
                      step="0.01"
                      value={row.exam}
                      onChange={(e) => updateRow(row.id, { exam: e.target.value })}
                    />
                  </td>
                  <td className="tool-out">{row.total === null ? 'n/a' : Math.round(row.total)}</td>
                  <td className="tool-out">{row.grade}</td>
                  <td className="tool-out">{row.position ?? 'n/a'}</td>
                  <td>
                    <button
                      type="button"
                      className="tool-x"
                      aria-label="Remove row"
                      onClick={() =>
                        setRows((prev) => (prev.length <= 1 ? prev.map((r) => ({ ...r, name: '', ca: '', exam: '' })) : prev.filter((r) => r.id !== row.id)))
                      }
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="tool-actions">
          <button type="button" className="btn btn-soft" onClick={() => setRows((prev) => [...prev, { id: nextId++, name: '', ca: '', exam: '' }])}>
            Add row
          </button>
          <button type="button" className="btn btn-ghost-ink" onClick={downloadCsv}>
            Download CSV
          </button>
          <button
            type="button"
            className="btn btn-ghost-ink"
            onClick={() => {
              setRows([
                { id: nextId++, name: '', ca: '', exam: '' },
                { id: nextId++, name: '', ca: '', exam: '' },
                { id: nextId++, name: '', ca: '', exam: '' },
              ]);
              setPaste('');
              setStatus('Cleared. Nothing was uploaded.');
            }}
          >
            Clear
          </button>
        </div>
        <label className="tool-paste">
          Paste Name, CA, Exam
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={4} placeholder="Ada, 28, 52" />
        </label>
        <button
          type="button"
          className="btn btn-soft"
          onClick={() => {
            const entries = paste
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line) => {
                const parts = line.includes('\t') ? line.split('\t') : line.split(/,|;/);
                const [name = '', ca = '', exam = ''] = parts.map((p) => p.trim());
                return { name, ca, exam };
              })
              .filter((e) => e.name || e.ca || e.exam);
            if (!entries.length) {
              setStatus('Could not read any rows. Use Name, CA, Exam separated by tabs or commas.');
              return;
            }
            setRows(entries.map((e) => ({ id: nextId++, ...e })));
            setStatus(`Loaded ${entries.length} row${entries.length === 1 ? '' : 's'} locally.`);
          }}
        >
          Apply paste
        </button>
        {status ? (
          <p className="tool-note" role="status">
            {status}
          </p>
        ) : (
          <p className="tool-note">Browser-only. Nothing you type leaves this device.</p>
        )}
      </div>
    </section>
  );
}
