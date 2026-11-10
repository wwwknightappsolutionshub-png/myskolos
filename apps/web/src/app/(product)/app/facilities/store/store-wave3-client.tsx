'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Location = { id: string; name: string; code: string; active: boolean };
type Line = { itemId: string; sizeId: string; qty: number; itemName?: string; sizeLabel?: string };
type Item = { id: string; name: string };
type Size = { id: string; label: string; qty: number };

export function StoreLocationsBoard() {
  const [error, setError] = useState('');
  const [rows, setRows] = useState<Location[]>([]);
  const load = useCallback(async () => {
    const res = await browserApi('/store/locations', { csrf: false });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message || 'Locations are not available.');
      return;
    }
    const data = (await res.json()) as { locations: Location[] };
    setRows(data.locations);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const res = await browserApi('/store/locations', {
      method: 'POST',
      body: JSON.stringify({ name: String(form.get('name') ?? ''), code: String(form.get('code') ?? '') }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message || 'Location was not saved.');
      return;
    }
    event.currentTarget.reset();
    await load();
  }
  return (
    <section className="ms-desk-panel">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <form className="ms-hostel-stack" onSubmit={(e) => void save(e)}>
        <TextField id="loc-name" name="name" label="Location name" required />
        <TextField id="loc-code" name="code" label="Code" required />
        <button type="submit" className="ms-led-primary">
          Add location
        </button>
      </form>
      <div className="ms-table-wrap">
        <table className="ms-hostel-table ms-store-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Code</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>{r.code}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function StoreRequisitionsBoard() {
  const [error, setError] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [itemId, setItemId] = useState('');
  const [rows, setRows] = useState<Array<{ id: string; status: string; requestedFor: string; note: string; lines: Line[] }>>(
    [],
  );
  const load = useCallback(async () => {
    const [req, listed] = await Promise.all([
      browserApi('/store/requisitions', { csrf: false }),
      browserApi('/store/items', { csrf: false }),
    ]);
    if (!req.ok) {
      const body = (await req.json().catch(() => ({}))) as { message?: string };
      setError(body.message || 'Requisitions are not available.');
      return;
    }
    const data = (await req.json()) as { requisitions: Array<{ id: string; status: string; requestedFor: string; note: string; lines: Line[] }> };
    setRows(data.requisitions);
    if (listed.ok) {
      const body = (await listed.json()) as { items: Item[] };
      setItems(body.items);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function loadSizes(id: string) {
    setItemId(id);
    if (!id) {
      setSizes([]);
      return;
    }
    const res = await browserApi(`/store/items/${id}`, { csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { item: { sizes: Size[] } };
    setSizes(body.item.sizes);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const res = await browserApi('/store/requisitions', {
      method: 'POST',
      body: JSON.stringify({
        requestedFor: 'department',
        departmentLabel: String(form.get('departmentLabel') ?? ''),
        note: String(form.get('note') ?? ''),
        lines: [
          {
            itemId: String(form.get('itemId') ?? ''),
            sizeId: String(form.get('sizeId') ?? ''),
            qty: Number(form.get('qty') ?? 0),
          },
        ],
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message || 'Requisition was not saved.');
      return;
    }
    event.currentTarget.reset();
    await load();
  }
  async function pack(id: string) {
    const res = await browserApi(`/store/requisitions/${id}/pack`, { method: 'POST', body: JSON.stringify({}) });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message || 'Pack failed.');
      return;
    }
    await load();
  }
  async function deny(id: string) {
    const res = await browserApi(`/store/requisitions/${id}/deny`, { method: 'POST', body: JSON.stringify({}) });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message || 'Deny failed.');
      return;
    }
    await load();
  }
  return (
    <section className="ms-desk-panel">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <p className="ms-led-meta">Packing creates ordinary issue movements. Write-off stays with the school administrator.</p>
      <form className="ms-hostel-stack" onSubmit={(e) => void save(e)}>
        <TextField id="req-dept" name="departmentLabel" label="Class or department" required />
        <label className="ms-field">
          <span className="ms-label">Item</span>
          <select className="ms-input" name="itemId" required value={itemId} onChange={(e) => void loadSizes(e.target.value)}>
            <option value="">Choose an item</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <label className="ms-field">
          <span className="ms-label">Size</span>
          <select className="ms-input" name="sizeId" required>
            {sizes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <TextField id="req-qty" name="qty" label="Quantity" type="number" required />
        <TextField id="req-note" name="note" label="Note" />
        <button type="submit" className="ms-led-primary">
          Submit requisition
        </button>
      </form>
      <div className="ms-table-wrap">
        <table className="ms-hostel-table ms-store-table">
          <thead>
            <tr>
              <th>For</th>
              <th>Status</th>
              <th>Lines</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.requestedFor}</td>
                <td>{r.status}</td>
                <td>{r.lines.map((l) => `${l.itemName ?? l.itemId} × ${l.qty}`).join(', ')}</td>
                <td>
                  {r.status === 'submitted' ? (
                    <>
                      <button type="button" className="ms-led-primary" onClick={() => void pack(r.id)}>
                        Pack
                      </button>{' '}
                      <button type="button" className="ms-led-secondary" onClick={() => void deny(r.id)}>
                        Deny
                      </button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function StorePacksBoard() {
  const [error, setError] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [itemId, setItemId] = useState('');
  const [packs, setPacks] = useState<Array<{ id: string; name: string; lines: Line[] }>>([]);
  const load = useCallback(async () => {
    const [p, listed] = await Promise.all([
      browserApi('/store/packs', { csrf: false }),
      browserApi('/store/items', { csrf: false }),
    ]);
    if (!p.ok) {
      const body = (await p.json().catch(() => ({}))) as { message?: string };
      setError(body.message || 'Packs are not available.');
      return;
    }
    const data = (await p.json()) as { packs: Array<{ id: string; name: string; lines: Line[] }> };
    setPacks(data.packs);
    if (listed.ok) {
      const body = (await listed.json()) as { items: Item[] };
      setItems(body.items);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function loadSizes(id: string) {
    setItemId(id);
    if (!id) {
      setSizes([]);
      return;
    }
    const res = await browserApi(`/store/items/${id}`, { csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { item: { sizes: Size[] } };
    setSizes(body.item.sizes);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const res = await browserApi('/store/packs', {
      method: 'POST',
      body: JSON.stringify({
        name: String(form.get('name') ?? ''),
        lines: [
          {
            itemId: String(form.get('itemId') ?? ''),
            sizeId: String(form.get('sizeId') ?? ''),
            qty: Number(form.get('qty') ?? 0),
          },
        ],
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message || 'Pack was not saved.');
      return;
    }
    event.currentTarget.reset();
    await load();
  }
  async function issue(id: string) {
    const studentId = window.prompt('Pupil id to issue this pack to');
    if (!studentId) return;
    const res = await browserApi(`/store/packs/${id}/issue`, {
      method: 'POST',
      body: JSON.stringify({ studentId }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message || 'Pack was not issued.');
      return;
    }
    await load();
  }
  return (
    <section className="ms-desk-panel">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <form className="ms-hostel-stack" onSubmit={(e) => void save(e)}>
        <TextField id="pack-name" name="name" label="Pack name" required />
        <label className="ms-field">
          <span className="ms-label">Item</span>
          <select className="ms-input" name="itemId" required value={itemId} onChange={(e) => void loadSizes(e.target.value)}>
            <option value="">Choose an item</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <label className="ms-field">
          <span className="ms-label">Size</span>
          <select className="ms-input" name="sizeId" required>
            {sizes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <TextField id="pack-qty" name="qty" label="Quantity" type="number" required />
        <button type="submit" className="ms-led-primary">
          Save pack
        </button>
      </form>
      <div className="ms-table-wrap">
        <table className="ms-hostel-table ms-store-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Contents</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {packs.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{p.lines.map((l) => `${l.itemName ?? l.itemId} × ${l.qty}`).join(', ')}</td>
                <td>
                  <button type="button" className="ms-led-primary" onClick={() => void issue(p.id)}>
                    Issue pack
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
