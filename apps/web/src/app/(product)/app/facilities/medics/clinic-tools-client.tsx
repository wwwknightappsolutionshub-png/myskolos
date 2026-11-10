'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Caps = { canWriteHealth?: boolean; canWriteSickbay?: boolean };
type StudentHit = { id: string; name: string; admissionNumber: string | null };

type Card = {
  studentId: string;
  name: string;
  admissionNumber: string | null;
  className: string;
  allergies: string;
  conditions: string;
  emergencyName: string;
  emergencyPhone: string;
};

type VaccineRow = {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  vaccineName: string;
  givenOn: string;
};

type StockItem = {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  expiryOn: string | null;
  notes: string;
};

type Excuse = {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  startsOn: string;
  endsOn: string;
  reason: string;
  status: string;
};

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ClinicToolsClient({
  tab,
  caps,
  onError,
}: {
  tab: 'cards' | 'vaccines' | 'cupboard' | 'excuses';
  caps: Caps | null;
  onError: (message: string) => void;
}) {
  const [cards, setCards] = useState<Card[]>([]);
  const [vaccines, setVaccines] = useState<VaccineRow[]>([]);
  const [items, setItems] = useState<StockItem[]>([]);
  const [excuses, setExcuses] = useState<Excuse[]>([]);
  const [stockName, setStockName] = useState('');
  const [stockQty, setStockQty] = useState('10');
  const [stockUnit, setStockUnit] = useState('tablet');
  const [student, setStudent] = useState<StudentHit | null>(null);
  const [stuQ, setStuQ] = useState('');
  const [stuHits, setStuHits] = useState<StudentHit[]>([]);
  const [startsOn, setStartsOn] = useState(todayIso());
  const [endsOn, setEndsOn] = useState(todayIso());
  const [reason, setReason] = useState('');

  const readErr = async (res: Response) => {
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    return data.message ?? data.code ?? 'Request failed';
  };

  const loadCards = useCallback(async () => {
    const res = await browserApi('/medics/cards', { csrf: false });
    if (!res.ok) {
      onError(await readErr(res));
      return;
    }
    const data = (await res.json()) as { cards: Card[] };
    setCards(data.cards);
  }, [onError]);

  const loadVaccines = useCallback(async () => {
    const res = await browserApi('/medics/vaccinations', { csrf: false });
    if (!res.ok) {
      onError(await readErr(res));
      return;
    }
    const data = (await res.json()) as { vaccinations: VaccineRow[] };
    setVaccines(data.vaccinations);
  }, [onError]);

  const loadStock = useCallback(async () => {
    const res = await browserApi('/medics/stock', { csrf: false });
    if (!res.ok) {
      onError(await readErr(res));
      return;
    }
    const data = (await res.json()) as { items: StockItem[] };
    setItems(data.items);
  }, [onError]);

  const loadExcuses = useCallback(async () => {
    const res = await browserApi('/medics/excuses', { csrf: false });
    if (!res.ok) {
      onError(await readErr(res));
      return;
    }
    const data = (await res.json()) as { excuses: Excuse[] };
    setExcuses(data.excuses);
  }, [onError]);

  useEffect(() => {
    if (tab === 'cards') void loadCards();
    if (tab === 'vaccines') void loadVaccines();
    if (tab === 'cupboard') void loadStock();
    if (tab === 'excuses') void loadExcuses();
  }, [tab, loadCards, loadVaccines, loadStock, loadExcuses]);

  async function searchStudents(q: string) {
    setStuQ(q);
    if (!q.trim()) {
      setStuHits([]);
      return;
    }
    const res = await browserApi(`/medics/students?q=${encodeURIComponent(q)}`, { csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { students: StudentHit[] };
    setStuHits(data.students);
  }

  async function addStock(e: FormEvent) {
    e.preventDefault();
    const res = await browserApi('/medics/stock', {
      method: 'POST',
      body: JSON.stringify({
        name: stockName.trim(),
        unit: stockUnit.trim() || 'unit',
        quantity: Number(stockQty) || 0,
      }),
    });
    if (!res.ok) {
      onError(await readErr(res));
      return;
    }
    const data = (await res.json()) as { items: StockItem[] };
    setItems(data.items);
    setStockName('');
  }

  async function moveStock(itemId: string, delta: number) {
    const res = await browserApi(`/medics/stock/${itemId}/move`, {
      method: 'POST',
      body: JSON.stringify({ delta, reason: delta > 0 ? 'restock' : 'used in clinic' }),
    });
    if (!res.ok) {
      onError(await readErr(res));
      return;
    }
    const data = (await res.json()) as { items: StockItem[] };
    setItems(data.items);
  }

  async function addExcuse(e: FormEvent) {
    e.preventDefault();
    if (!student) {
      onError('Choose a pupil first.');
      return;
    }
    const res = await browserApi('/medics/excuses', {
      method: 'POST',
      body: JSON.stringify({
        studentId: student.id,
        startsOn,
        endsOn,
        reason: reason.trim(),
      }),
    });
    if (!res.ok) {
      onError(await readErr(res));
      return;
    }
    const data = (await res.json()) as { excuses: Excuse[] };
    setExcuses(data.excuses);
    setReason('');
    setStudent(null);
    setStuQ('');
  }

  async function returnExcuse(id: string) {
    const res = await browserApi(`/medics/excuses/${id}/return`, { method: 'POST', body: JSON.stringify({}) });
    if (!res.ok) {
      onError(await readErr(res));
      return;
    }
    const data = (await res.json()) as { excuses: Excuse[] };
    setExcuses(data.excuses);
  }

  if (tab === 'cards') {
    return (
      <section className="ms-desk-panel">
        <p className="ms-medics-note">
          Allergy and chronic-condition cards for teachers and clinic staff. Blood group, staff notes and
          insurance stay on the full health file.
        </p>
        <div className="ms-table-wrap">
          <table className="ms-hostel-table ms-store-table">
            <thead>
              <tr>
                <th>Pupil</th>
                <th>Allergies / conditions</th>
                <th>Emergency</th>
              </tr>
            </thead>
            <tbody>
              {cards.length === 0 ? (
                <tr>
                  <td colSpan={3}>No allergy or chronic cards yet.</td>
                </tr>
              ) : (
                cards.map((row) => (
                  <tr key={row.studentId}>
                    <td>
                      <Link className="ms-transport-link" href={`/app/facilities/medics/health/${row.studentId}`}>
                        {row.name}
                      </Link>
                      <div className="ms-led-meta">
                        {[row.admissionNumber, row.className].filter((v) => v && v !== '—').join(' · ')}
                      </div>
                    </td>
                    <td>
                      {row.allergies || '—'}
                      {row.conditions ? (
                        <>
                          <br />
                          {row.conditions}
                        </>
                      ) : null}
                    </td>
                    <td>{[row.emergencyName, row.emergencyPhone].filter(Boolean).join(' · ') || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  if (tab === 'vaccines') {
    return (
      <section className="ms-desk-panel">
        <p className="ms-medics-note">School-wide vaccination register from recorded pupil files.</p>
        <div className="ms-table-wrap">
          <table className="ms-hostel-table ms-store-table">
            <thead>
              <tr>
                <th>Pupil</th>
                <th>Vaccine</th>
                <th>Given</th>
              </tr>
            </thead>
            <tbody>
              {vaccines.length === 0 ? (
                <tr>
                  <td colSpan={3}>No vaccinations recorded.</td>
                </tr>
              ) : (
                vaccines.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {row.studentName}
                      <div className="ms-led-meta">{row.className}</div>
                    </td>
                    <td>{row.vaccineName}</td>
                    <td>{row.givenOn}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  if (tab === 'cupboard') {
    return (
      <>
        {caps?.canWriteSickbay ? (
          <section className="ms-desk-panel">
            <form className="ms-medics-daybar" onSubmit={(e) => void addStock(e)}>
              <label className="ms-field">
                <span className="ms-label">Medicine / first-aid item</span>
                <input className="ms-input" value={stockName} onChange={(e) => setStockName(e.target.value)} />
              </label>
              <label className="ms-field">
                <span className="ms-label">Qty</span>
                <input className="ms-input" value={stockQty} onChange={(e) => setStockQty(e.target.value)} />
              </label>
              <label className="ms-field">
                <span className="ms-label">Unit</span>
                <input className="ms-input" value={stockUnit} onChange={(e) => setStockUnit(e.target.value)} />
              </label>
              <button type="submit" className="ms-led-primary">
                Add to cupboard
              </button>
            </form>
          </section>
        ) : (
          <Alert>Only the health officer or school admin can change cupboard quantities.</Alert>
        )}
        <section className="ms-desk-panel">
          <div className="ms-table-wrap">
            <table className="ms-hostel-table ms-store-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>On hand</th>
                  <th>Expiry</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={4}>Cupboard is empty.</td>
                  </tr>
                ) : (
                  items.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {row.name}
                        <div className="ms-led-meta">{row.notes}</div>
                      </td>
                      <td>
                        {row.quantity} {row.unit}
                      </td>
                      <td>{row.expiryOn || '—'}</td>
                      <td>
                        {caps?.canWriteSickbay ? (
                          <>
                            <button type="button" className="ms-led-secondary" onClick={() => void moveStock(row.id, 1)}>
                              +1
                            </button>{' '}
                            <button type="button" className="ms-led-secondary" onClick={() => void moveStock(row.id, -1)}>
                              −1
                            </button>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      {caps?.canWriteHealth ? (
        <section className="ms-desk-panel">
          <form className="ms-medics-daybar" onSubmit={(e) => void addExcuse(e)}>
            <label className="ms-field">
              <span className="ms-label">Pupil</span>
              <input
                className="ms-input"
                value={stuQ}
                onChange={(e) => void searchStudents(e.target.value)}
                placeholder="Name or admission number"
              />
            </label>
            <label className="ms-field">
              <span className="ms-label">From</span>
              <input className="ms-input" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Until</span>
              <input className="ms-input" type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Reason</span>
              <input className="ms-input" value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <button type="submit" className="ms-led-primary">
              Excuse from PE
            </button>
          </form>
          {stuHits.length > 0 ? (
            <ul className="ms-store-suggest">
              {stuHits.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setStudent(s);
                      setStuQ(s.name);
                      setStuHits([]);
                    }}
                  >
                    {s.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      <section className="ms-desk-panel">
        <div className="ms-table-wrap">
          <table className="ms-hostel-table ms-store-table">
            <thead>
              <tr>
                <th>Pupil</th>
                <th>Dates</th>
                <th>Reason</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {excuses.length === 0 ? (
                <tr>
                  <td colSpan={4}>No PE excuses.</td>
                </tr>
              ) : (
                excuses.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {row.studentName}
                      <div className="ms-led-meta">{row.className}</div>
                    </td>
                    <td>
                      {row.startsOn} → {row.endsOn}
                    </td>
                    <td>{row.reason}</td>
                    <td>
                      {row.status}
                      {caps?.canWriteHealth && row.status === 'active' ? (
                        <>
                          {' '}
                          <button type="button" className="ms-led-secondary" onClick={() => void returnExcuse(row.id)}>
                            Return to class
                          </button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
