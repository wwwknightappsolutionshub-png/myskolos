'use client';

import { useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard, CtrlPage, CtrlToggle, patchControl } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

type Cat = ControlBundle['behaviourCategories'][number];

export function BehaviourPointsClient({ data }: { data: ControlBundle }) {
  const [on, setOn] = useState(data.settings.behaviourPointsEnabled);
  const [cats, setCats] = useState<Cat[]>(data.behaviourCategories);
  const [kind, setKind] = useState<'commendation' | 'concern'>('commendation');
  const [name, setName] = useState('');
  const [points, setPoints] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function saveToggle() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await patchControl({ behaviourPointsEnabled: on });
      setOk('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  async function addCategory() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await browserApi('/school/control-centre/behaviour-categories', {
        method: 'POST',
        body: JSON.stringify({ kind, name, points: Number(points) }),
      });
      const json = (await res.json()) as { category?: Cat; message?: string };
      if (!res.ok || !json.category) throw new Error(json.message ?? 'Could not add category');
      setCats((prev) => [...prev, json.category!].sort((a, b) => a.name.localeCompare(b.name)));
      setName('');
      setPoints('1');
      setOk('Category added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add category');
    } finally {
      setBusy(false);
    }
  }

  async function removeCategory(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/school/control-centre/behaviour-categories/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Could not remove category');
      setCats((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove category');
    } finally {
      setBusy(false);
    }
  }

  return (
    <CtrlPage
      title="Behaviour points"
      detail="When points are on, a teacher recording a commendation or a concern can choose a category, and the category’s points count towards the student’s total for the term. Points are optional: with them off, behaviour records work exactly as before."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>Use behaviour points</strong>
            <p className="ms-ccpg-muted">{on ? 'On' : 'Off'}</p>
          </div>
          <CtrlToggle on={on} onChange={setOn} label="Use behaviour points" />
        </div>
        <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void saveToggle()}>
          Save
        </button>
      </CtrlCard>
      <section className="ms-ccpg-stack">
      <h2 className="ms-ccpg-h2">Categories</h2>
      <p className="ms-ccpg-muted">
        A commendation scores 1 to 10 points and a concern takes 1 to 10 away. Changing a value
        affects new records only.
      </p>
      {cats.length === 0 ? (
        <div className="ms-ccpg-empty">No categories yet. Add the first one below.</div>
      ) : (
        <CtrlCard>
          <ul className="ms-ccpg-list">
            {cats.map((c) => (
              <li key={c.id}>
                <span>
                  {c.name} · {c.kind} · {c.kind === 'concern' ? '−' : '+'}
                  {c.points}
                </span>
                <button type="button" className="ms-ccpg-textbtn" disabled={busy} onClick={() => void removeCategory(c.id)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </CtrlCard>
      )}
      <CtrlCard>
        <strong>Add a category</strong>
        <div className="ms-ccpg-inline" style={{ margin: '0.7rem 0' }}>
          <label className="ms-ccpg-check">
            <input
              type="radio"
              name="beh-kind"
              checked={kind === 'commendation'}
              onChange={() => setKind('commendation')}
            />
            Commendation
          </label>
          <label className="ms-ccpg-check">
            <input
              type="radio"
              name="beh-kind"
              checked={kind === 'concern'}
              onChange={() => setKind('concern')}
            />
            Concern
          </label>
        </div>
        <div className="ms-ccpg-inline">
          <label className="ms-ccpg-label" style={{ flex: 1 }}>
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="For example, Helping others"
            />
          </label>
          <label className="ms-ccpg-label" style={{ width: '7rem' }}>
            Points added
            <input
              value={points}
              onChange={(e) => setPoints(e.target.value.replace(/\D/g, '').slice(0, 2))}
              inputMode="numeric"
            />
          </label>
        </div>
        <p className="ms-ccpg-muted">A whole number from 1 to 10.</p>
        <button type="button" className="ms-led-primary" disabled={busy || !name.trim()} onClick={() => void addCategory()}>
          Add category
        </button>
      </CtrlCard>
      </section>
    </CtrlPage>
  );
}
