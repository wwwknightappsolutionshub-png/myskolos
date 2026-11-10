'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { StoreModal, formatNaira, nairaToKobo } from './store-ui';

type Size = { id: string; label: string; qty: number; sellingPriceKobo: number | null; avgCostKobo: number };
type Item = {
  id: string;
  name: string;
  categoryName: string;
  code: string | null;
  unit: string;
  reorderQty: number;
  sellingPriceKobo: number | null;
  notes: string;
  status: string;
  qty: number;
  valueKobo: number;
  sizes: Size[];
  history: Array<{
    id: string;
    kind: string;
    sizeLabel?: string;
    qty: number;
    actor: string;
    note?: string;
    createdAt: string;
  }>;
};
type Caps = { canOps?: boolean; canWriteOff?: boolean; admin?: boolean };

function formatWhen(value: string): string {
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function movementLabel(kind: string): string {
  if (kind === 'receive') return 'Added stock';
  if (kind === 'issue') return 'Issued';
  if (kind === 'sale') return 'Sold';
  if (kind === 'return') return 'Returned';
  if (kind === 'write_off') return 'Written off';
  if (kind === 'count_adjust') return 'Count adjustment';
  return kind.replace(/_/g, ' ');
}

function formatSignedQty(qty: number): string {
  if (qty > 0) return `+${qty}`;
  return String(qty);
}

export function StoreItemClient({ itemId }: { itemId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [item, setItem] = useState<Item | null>(null);
  const [caps, setCaps] = useState<Caps | null>(null);
  const [modal, setModal] = useState<null | 'restock' | 'issue' | 'sell' | 'return' | 'writeoff' | 'change'>(null);
  const [issuedTo, setIssuedTo] = useState<'student' | 'staff' | 'department'>('student');
  const [personQ, setPersonQ] = useState('');
  const [personId, setPersonId] = useState('');
  const [people, setPeople] = useState<Array<{ id?: string; accountId?: string; name: string }>>([]);
  const [classes, setClasses] = useState<Array<{ id: string; name: string }>>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [sellQty, setSellQty] = useState(1);
  const [sellSizeId, setSellSizeId] = useState('');
  const [restockSizeId, setRestockSizeId] = useState('');

  const load = useCallback(async () => {
    const [ctxRes, itemRes] = await Promise.all([browserApi('/store/context'), browserApi(`/store/items/${itemId}`)]);
    if (!ctxRes.ok || !itemRes.ok) {
      const body = (await (itemRes.ok ? ctxRes : itemRes).json().catch(() => ({}))) as { message?: string };
      throw new Error(body.message ?? 'Unable to load item');
    }
    const ctx = (await ctxRes.json()) as { caps: Caps };
    const body = (await itemRes.json()) as { item: Item };
    setCaps(ctx.caps);
    setItem(body.item);
    setSellSizeId(body.item.sizes[0]?.id ?? '');
    setRestockSizeId((cur) => cur || body.item.sizes[0]?.id || '');
  }, [itemId]);

  useEffect(() => {
    void load().catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unable to load item'));
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const sellSize = item?.sizes.find((s) => s.id === sellSizeId) ?? item?.sizes[0];
  const sellTotal = (sellSize?.sellingPriceKobo ?? 0) * sellQty;

  async function searchPeople(kind: 'student' | 'staff', q: string) {
    setPersonQ(q);
    setPersonId('');
    if (!q.trim()) {
      setPeople([]);
      return;
    }
    const path = kind === 'student' ? `/store/students?q=${encodeURIComponent(q)}` : `/store/staff?q=${encodeURIComponent(q)}`;
    const res = await browserApi(path);
    if (!res.ok) return;
    const body = (await res.json()) as { students?: Array<{ id: string; name: string }>; staff?: Array<{ accountId: string; name: string }> };
    setPeople(body.students ?? body.staff ?? []);
  }

  async function loadDepartments() {
    const res = await browserApi('/store/departments');
    if (!res.ok) return;
    const body = (await res.json()) as { classes: Array<{ id: string; name: string }>; departments: string[] };
    setClasses(body.classes);
    setDepartments(body.departments);
  }

  async function post(path: string, body: unknown, okMsg: string) {
    const res = await browserApi(path, { method: 'POST', body: JSON.stringify(body) });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      setError(err.message ?? 'Request failed');
      return;
    }
    setModal(null);
    setToast(okMsg);
    await load();
  }

  async function restock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const cost = nairaToKobo(String(fd.get('cost') ?? ''));
    await post(
      `/store/items/${itemId}/receive`,
      {
        sizeId: String(fd.get('sizeId')),
        qty: Number(fd.get('qty')),
        ...(cost != null ? { unitCostKobo: cost } : {}),
        ...(String(fd.get('supplier') ?? '').trim() ? { supplier: String(fd.get('supplier')) } : {}),
        ...(String(fd.get('note') ?? '').trim() ? { deliveryNote: String(fd.get('note')) } : {}),
      },
      'Stock received',
    );
  }

  async function issue(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await post(
      `/store/items/${itemId}/issue`,
      {
        sizeId: String(fd.get('sizeId')),
        qty: Number(fd.get('qty')),
        issuedTo,
        ...(issuedTo === 'student' ? { studentId: personId } : {}),
        ...(issuedTo === 'staff' ? { staffAccountId: personId } : {}),
        ...(issuedTo === 'department' && String(fd.get('classGroupId') ?? '')
          ? { classGroupId: String(fd.get('classGroupId')) }
          : {}),
        ...(issuedTo === 'department' && String(fd.get('departmentLabel') ?? '')
          ? { departmentLabel: String(fd.get('departmentLabel')) }
          : {}),
        ...(String(fd.get('note') ?? '').trim() ? { note: String(fd.get('note')) } : {}),
      },
      'Issued',
    );
  }

  async function sell(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await post(
      `/store/items/${itemId}/sell`,
      {
        sizeId: String(fd.get('sizeId')),
        qty: Number(fd.get('qty')),
        studentId: personId,
        ...(String(fd.get('receipt') ?? '').trim() ? { receiptNo: String(fd.get('receipt')) } : {}),
      },
      'Sold and billed',
    );
  }

  async function takeBack(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await post(
      `/store/items/${itemId}/return`,
      {
        sizeId: String(fd.get('sizeId')),
        qty: Number(fd.get('qty')),
        returnedBy: issuedTo,
        ...(issuedTo === 'student' ? { studentId: personId } : {}),
        ...(issuedTo === 'staff' ? { staffAccountId: personId } : {}),
        ...(issuedTo === 'department' && String(fd.get('classGroupId') ?? '')
          ? { classGroupId: String(fd.get('classGroupId')) }
          : {}),
        ...(issuedTo === 'department' && String(fd.get('departmentLabel') ?? '')
          ? { departmentLabel: String(fd.get('departmentLabel')) }
          : {}),
        ...(String(fd.get('note') ?? '').trim() ? { note: String(fd.get('note')) } : {}),
      },
      'Taken back',
    );
  }

  async function writeOff(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await post(
      `/store/items/${itemId}/write-off`,
      {
        sizeId: String(fd.get('sizeId')),
        qty: Number(fd.get('qty')),
        reason: String(fd.get('reason') ?? ''),
      },
      'Written off',
    );
  }

  async function change(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const selling = nairaToKobo(String(fd.get('selling') ?? ''));
    const res = await browserApi(`/store/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: String(fd.get('name') ?? ''),
        unit: String(fd.get('unit') ?? ''),
        reorderQty: Number(fd.get('reorder') || 0),
        sellingPriceKobo: selling,
        notes: String(fd.get('notes') ?? ''),
        ...(String(fd.get('code') ?? '').trim() ? { code: String(fd.get('code')) } : { code: null }),
      }),
    });
    if (!res.ok) {
      setError('Unable to save');
      return;
    }
    const addQty = Number(fd.get('addQty') || 0);
    const addSizeId = String(fd.get('addSizeId') ?? item?.sizes[0]?.id ?? '');
    if (addQty > 0) {
      if (!addSizeId) {
        setError('Add a size before adding stock');
        await load();
        return;
      }
      const rec = await browserApi(`/store/items/${itemId}/receive`, {
        method: 'POST',
        body: JSON.stringify({ sizeId: addSizeId, qty: addQty }),
      });
      if (!rec.ok) {
        const err = (await rec.json().catch(() => ({}))) as { message?: string };
        setError(err.message ?? 'Saved the item, but could not add stock');
        await load();
        return;
      }
    }
    setModal(null);
    setToast(addQty > 0 ? 'Saved and stock added' : 'Saved');
    await load();
  }

  async function addSize(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await browserApi(`/store/items/${itemId}/sizes`, {
      method: 'POST',
      body: JSON.stringify({ sizeLabel: String(fd.get('sizeLabel') ?? '') }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Unable to add size');
      return;
    }
    (e.currentTarget as HTMLFormElement).reset();
    await load();
  }

  const sizeSelect = (name = 'sizeId') => (
    <label className="ms-field">
      <span className="ms-label">Size</span>
      <select className="ms-input" name={name} required defaultValue={item?.sizes[0]?.id}>
        {(item?.sizes ?? []).map((s) => (
          <option key={s.id} value={s.id}>
            {s.label} ({s.qty} in stock)
          </option>
        ))}
      </select>
    </label>
  );

  const personPicker = (kind: 'student' | 'staff') => (
    <div className="ms-store-suggest">
      <label className="ms-field">
        <span className="ms-label">{kind === 'student' ? 'Student' : 'Staff member'}</span>
        <input
          className="ms-input"
          value={personQ}
          placeholder={kind === 'student' ? 'Name or admission number' : 'Name'}
          onChange={(e) => void searchPeople(kind, e.target.value)}
          required={!personId}
        />
      </label>
      {people.length > 0 && !personId ? (
        <ul>
          {people.map((p) => {
            const id = p.id ?? p.accountId ?? '';
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => {
                    setPersonId(id);
                    setPersonQ(p.name);
                    setPeople([]);
                  }}
                >
                  {p.name}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );

  if (!item) {
    return error ? <Alert tone="error">{error}</Alert> : <p>Loading…</p>;
  }

  return (
    <div className="ms-desk">
      {toast ? (
        <div className="ms-transport-toast-full" role="status">
          {toast}
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <p>
        <Link className="ms-transport-link" href="/app/facilities/store">
          ← Store
        </Link>
      </p>
      <div className="ms-transport-alertrow">
        <div>
          <h2 style={{ margin: 0 }}>{item.name}</h2>
          <p className="ms-led-meta">
            {item.categoryName}
            {item.code ? ` · ${item.code}` : ''} · counted in {item.unit}
          </p>
        </div>
        {caps?.canOps ? (
          <div className="ms-store-actions">
            {item.status === 'active' ? (
              <button
                type="button"
                className="ms-led-primary"
                onClick={() => {
                  setRestockSizeId(item.sizes[0]?.id ?? '');
                  setModal('restock');
                }}
              >
                Add stock
              </button>
            ) : null}
            <button type="button" className="ms-led-secondary" onClick={() => setModal('change')}>
              Change
            </button>
            {item.status === 'active' ? (
              <button
                type="button"
                className="ms-led-secondary"
                onClick={() => void post(`/store/items/${itemId}/stop`, {}, 'Stopped stocking')}
              >
                Stop stocking
              </button>
            ) : (
              <span className="ms-led-meta">Stopped</span>
            )}
          </div>
        ) : null}
      </div>
      <div className="ms-store-kpis">
        <div className="ms-store-kpi">
          <strong>
            {item.qty} {item.unit}
          </strong>
          <span>In stock</span>
        </div>
        <div className="ms-store-kpi">
          <strong>{item.reorderQty || '—'}</strong>
          <span>Reorder when down to</span>
        </div>
        <div className="ms-store-kpi">
          <strong>{formatNaira(item.sellingPriceKobo)}</strong>
          <span>Selling price</span>
        </div>
        <div className="ms-store-kpi">
          <strong>{formatNaira(item.valueKobo)}</strong>
          <span>Stock value at cost</span>
        </div>
      </div>
      {caps?.canOps ? (
        <div className="ms-perf-pills">
          <button
            type="button"
            className="ms-perf-pill ms-perf-pill--on"
            onClick={() => {
              setRestockSizeId(item.sizes[0]?.id ?? '');
              setModal('restock');
            }}
          >
            Add stock
          </button>
          <button type="button" className="ms-perf-pill" onClick={() => { setIssuedTo('student'); setModal('issue'); void loadDepartments(); }}>
            Issue
          </button>
          <button type="button" className="ms-perf-pill" onClick={() => setModal('sell')}>
            Sell to a student
          </button>
          <button type="button" className="ms-perf-pill" onClick={() => { setIssuedTo('student'); setModal('return'); void loadDepartments(); }}>
            Take back a return
          </button>
          {caps.canWriteOff ? (
            <button type="button" className="ms-perf-pill" onClick={() => setModal('writeoff')}>
              Write off
            </button>
          ) : null}
        </div>
      ) : null}
      <section className="ms-desk-panel">
        <h3>Sizes</h3>
        <div className="ms-table-wrap">
          <table className="ms-hostel-table ms-store-table">
            <thead>
              <tr>
                <th>Size</th>
                <th>In stock</th>
                <th>Price</th>
                <th>Average cost</th>
                {caps?.canOps && item.status === 'active' ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {item.sizes.length === 0 ? (
                <tr>
                  <td colSpan={caps?.canOps && item.status === 'active' ? 5 : 4}>No sizes yet.</td>
                </tr>
              ) : (
                item.sizes.map((s) => (
                  <tr key={s.id}>
                    <td>{s.label}</td>
                    <td>{s.qty}</td>
                    <td>{formatNaira(s.sellingPriceKobo)}</td>
                    <td>{s.avgCostKobo ? formatNaira(s.avgCostKobo) : '—'}</td>
                    {caps?.canOps && item.status === 'active' ? (
                      <td>
                        <button
                          type="button"
                          className="ms-transport-link"
                          onClick={() => {
                            setRestockSizeId(s.id);
                            setModal('restock');
                          }}
                        >
                          Add stock
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
      {caps?.canOps ? (
        <section className="ms-desk-panel">
          <form className="ms-store-sizeadd" onSubmit={(e) => void addSize(e)}>
            <label className="ms-field">
              <span className="ms-label">Add a size</span>
              <input className="ms-input" name="sizeLabel" placeholder="e.g. Size 14" required />
            </label>
            <button type="submit" className="ms-led-secondary">
              + Add size
            </button>
          </form>
        </section>
      ) : null}
      <section className="ms-desk-panel">
        <h3>History</h3>
        <div className="ms-table-wrap">
          <table className="ms-hostel-table ms-store-table">
            <thead>
              <tr>
                <th>When</th>
                <th>What</th>
                <th>Size</th>
                <th>Qty</th>
                <th>By</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {item.history.length === 0 ? (
                <tr>
                  <td colSpan={6}>Nothing has moved yet. Add stock to begin.</td>
                </tr>
              ) : (
                item.history.map((h) => (
                  <tr key={h.id}>
                    <td>{formatWhen(h.createdAt)}</td>
                    <td>{movementLabel(h.kind)}</td>
                    <td>{h.sizeLabel && h.sizeLabel !== '—' ? h.sizeLabel : '—'}</td>
                    <td>{formatSignedQty(h.qty)}</td>
                    <td>{h.actor}</td>
                    <td>{h.note?.trim() ? h.note : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {modal === 'restock' ? (
        <StoreModal title={`Add stock: ${item.name}`} onClose={() => setModal(null)}>
          <p className="ms-led-meta">Add a quantity to what is already in stock.</p>
          <form className="ms-hostel-stack" onSubmit={(e) => void restock(e)}>
            <label className="ms-field">
              <span className="ms-label">Size</span>
              <select className="ms-input" name="sizeId" required value={restockSizeId || item.sizes[0]?.id} onChange={(e) => setRestockSizeId(e.target.value)}>
                {item.sizes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({s.qty} in stock)
                  </option>
                ))}
              </select>
            </label>
            <label className="ms-field">
              <span className="ms-label">How many ({item.unit})</span>
              <input className="ms-input" name="qty" type="number" min={1} defaultValue={1} required />
            </label>
            <label className="ms-field">
              <span className="ms-label">Cost of one, in naira (optional)</span>
              <input className="ms-input" name="cost" placeholder="Used for the stock's value" />
            </label>
            <label className="ms-field">
              <span className="ms-label">Supplier (optional)</span>
              <input className="ms-input" name="supplier" />
            </label>
            <label className="ms-field">
              <span className="ms-label">Delivery note or invoice no. (optional)</span>
              <input className="ms-input" name="note" />
            </label>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Add stock
              </button>
            </div>
          </form>
        </StoreModal>
      ) : null}

      {modal === 'issue' ? (
        <StoreModal title={`Issue from the store: ${item.name}`} onClose={() => setModal(null)}>
          <p className="ms-led-meta">Hand items out without charging: to a student, a member of staff or a department.</p>
          <form className="ms-hostel-stack" onSubmit={(e) => void issue(e)}>
            {sizeSelect()}
            <label className="ms-field">
              <span className="ms-label">How many ({item.unit})</span>
              <input className="ms-input" name="qty" type="number" min={1} defaultValue={1} required />
            </label>
            <div className="ms-perf-pills">
              {(['student', 'staff', 'department'] as const).map((k) => (
                <button key={k} type="button" className={issuedTo === k ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => { setIssuedTo(k); setPersonId(''); setPersonQ(''); }}>
                  {k === 'student' ? 'A student' : k === 'staff' ? 'A member of staff' : 'A department'}
                </button>
              ))}
            </div>
            {issuedTo === 'student' ? personPicker('student') : null}
            {issuedTo === 'staff' ? personPicker('staff') : null}
            {issuedTo === 'department' ? (
              <>
                <label className="ms-field">
                  <span className="ms-label">Class</span>
                  <select className="ms-input" name="classGroupId" defaultValue="">
                    <option value="">Select One</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ms-field">
                  <span className="ms-label">Or department</span>
                  <select className="ms-input" name="departmentLabel" defaultValue="">
                    <option value="">Select One</option>
                    {departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}
            <label className="ms-field">
              <span className="ms-label">Note (optional)</span>
              <input className="ms-input" name="note" />
            </label>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Issue
              </button>
            </div>
          </form>
        </StoreModal>
      ) : null}

      {modal === 'sell' ? (
        <StoreModal title={`Sell to a student: ${item.name}`} onClose={() => setModal(null)}>
          <p className="ms-led-meta">The amount is added to the child’s bill and shows on their next invoice.</p>
          <form className="ms-hostel-stack" onSubmit={(e) => void sell(e)}>
            <label className="ms-field">
              <span className="ms-label">Size</span>
              <select className="ms-input" name="sizeId" required value={sellSizeId} onChange={(e) => setSellSizeId(e.target.value)}>
                {item.sizes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({s.qty} in stock)
                  </option>
                ))}
              </select>
            </label>
            <label className="ms-field">
              <span className="ms-label">How many ({item.unit})</span>
              <input className="ms-input" name="qty" type="number" min={1} value={sellQty} onChange={(e) => setSellQty(Number(e.target.value) || 1)} required />
            </label>
            {personPicker('student')}
            <p className="ms-led-meta">
              {sellQty} × {formatNaira(sellSize?.sellingPriceKobo ?? 0)} = {formatNaira(sellTotal)}, added to the child’s bill.
            </p>
            <label className="ms-field">
              <span className="ms-label">Receipt no. (optional)</span>
              <input className="ms-input" name="receipt" />
            </label>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Sell and bill
              </button>
            </div>
          </form>
        </StoreModal>
      ) : null}

      {modal === 'return' ? (
        <StoreModal title={`Take back a return: ${item.name}`} onClose={() => setModal(null)}>
          <p className="ms-led-meta">Put returned items back into stock.</p>
          <form className="ms-hostel-stack" onSubmit={(e) => void takeBack(e)}>
            {sizeSelect()}
            <label className="ms-field">
              <span className="ms-label">How many ({item.unit})</span>
              <input className="ms-input" name="qty" type="number" min={1} defaultValue={1} required />
            </label>
            <div className="ms-perf-pills">
              {(['student', 'staff', 'department'] as const).map((k) => (
                <button key={k} type="button" className={issuedTo === k ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => setIssuedTo(k)}>
                  {k === 'student' ? 'A student' : k === 'staff' ? 'A member of staff' : 'A department'}
                </button>
              ))}
            </div>
            {issuedTo === 'student' ? personPicker('student') : null}
            {issuedTo === 'staff' ? personPicker('staff') : null}
            {issuedTo === 'department' ? (
              <label className="ms-field">
                <span className="ms-label">Class</span>
                <select className="ms-input" name="classGroupId" defaultValue="">
                  <option value="">Select One</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="ms-field">
              <span className="ms-label">Note (optional)</span>
              <input className="ms-input" name="note" />
            </label>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Take back
              </button>
            </div>
          </form>
        </StoreModal>
      ) : null}

      {modal === 'writeoff' ? (
        <StoreModal title={`Write off: ${item.name}`} onClose={() => setModal(null)}>
          <p className="ms-led-meta">Remove items that are damaged, lost or out of date. Say why.</p>
          <form className="ms-hostel-stack" onSubmit={(e) => void writeOff(e)}>
            {sizeSelect()}
            <label className="ms-field">
              <span className="ms-label">How many ({item.unit})</span>
              <input className="ms-input" name="qty" type="number" min={1} defaultValue={1} required />
            </label>
            <label className="ms-field">
              <span className="ms-label">Why</span>
              <input className="ms-input" name="reason" placeholder="e.g. Damaged by rain" required />
            </label>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Write off
              </button>
            </div>
          </form>
        </StoreModal>
      ) : null}

      {modal === 'change' ? (
        <StoreModal title="Change item" onClose={() => setModal(null)}>
          <form className="ms-hostel-stack" onSubmit={(e) => void change(e)}>
            <label className="ms-field">
              <span className="ms-label">Name</span>
              <input className="ms-input" name="name" defaultValue={item.name} required />
            </label>
            <label className="ms-field">
              <span className="ms-label">Code (optional)</span>
              <input className="ms-input" name="code" defaultValue={item.code ?? ''} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Counted in</span>
              <input className="ms-input" name="unit" defaultValue={item.unit} required />
            </label>
            <label className="ms-field">
              <span className="ms-label">Reorder when down to</span>
              <input className="ms-input" name="reorder" type="number" defaultValue={item.reorderQty} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Selling price in naira (optional)</span>
              <input className="ms-input" name="selling" defaultValue={item.sellingPriceKobo != null ? String(item.sellingPriceKobo / 100) : ''} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Notes (optional)</span>
              <input className="ms-input" name="notes" defaultValue={item.notes} />
            </label>
            {item.sizes.length > 1 ? (
              <label className="ms-field">
                <span className="ms-label">Add stock to size (optional)</span>
                <select className="ms-input" name="addSizeId" defaultValue={item.sizes[0]?.id}>
                  {item.sizes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.qty} in stock)
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <input type="hidden" name="addSizeId" value={item.sizes[0]?.id ?? ''} />
            )}
            <label className="ms-field">
              <span className="ms-label">Add stock quantity (optional)</span>
              <input className="ms-input" name="addQty" type="number" min={1} placeholder="Adds to the quantity already in stock" />
            </label>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Save
              </button>
            </div>
          </form>
        </StoreModal>
      ) : null}
    </div>
  );
}
