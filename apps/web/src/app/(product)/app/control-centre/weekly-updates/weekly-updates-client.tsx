'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard, CtrlPage, CtrlToggle, patchControl } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

type Note = {
  id: string;
  weekStart: string;
  weekEnd: string;
  body: string;
  absences: number;
  lates: number;
  newResults: number;
  sentAt: string;
  recipientCount: number;
};

export function WeeklyUpdatesClient({ data }: { data: ControlBundle }) {
  const [on, setOn] = useState(data.settings.weeklyUpdatesEnabled);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    void refresh();
    // Initial recently-sent list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveToggle(next: boolean) {
    setBusy(true);
    setError(null);
    setOk(null);
    const previous = on;
    setOn(next);
    try {
      await patchControl({ weeklyUpdatesEnabled: next });
      setOk(next ? 'Weekly updates will send on Monday mornings.' : 'Weekly updates are off.');
    } catch (err) {
      setOn(previous);
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi('/school/control-centre/weekly-updates');
      const json = (await res.json()) as { notes?: Note[]; message?: string };
      if (!res.ok) throw new Error(json.message ?? 'Could not load sent notes');
      setNotes(json.notes ?? []);
      setLoaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sent notes');
    } finally {
      setBusy(false);
    }
  }

  return (
    <CtrlPage
      title="Weekly parent updates"
      detail="Every Monday morning, each child whose week had something in it — a new result, an absence, a late mark — gets a short note written for their parent, sent to the portal and by email."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <div className="ms-ccpg-callout">
        <strong>These notes are sent to parents without a teacher reading them first.</strong>
        <p>
          They are written from attendance and scores only, and never name a child or make a
          judgement your records don’t support. Even so, read a few below before you leave this on
          — and switch it off here the moment it writes something you wouldn’t send yourself.
        </p>
      </div>
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>Send weekly updates</strong>
            <p className="ms-ccpg-muted">Off by default. Monday mornings, one note per child per week.</p>
          </div>
          <CtrlToggle
            on={on}
            disabled={busy}
            onChange={(next) => void saveToggle(next)}
            label="Send weekly updates"
          />
        </div>
      </CtrlCard>
      <p className="ms-ccpg-kicker">Recently sent</p>
      {loaded && notes.length === 0 ? <p>Nothing sent yet.</p> : null}
      {!loaded ? <p className="ms-ccpg-muted">Refresh to load notes already sent this term.</p> : null}
      {notes.length > 0 ? (
        <ul className="ms-ccpg-list">
          {notes.map((note) => (
            <li key={note.id}>
              <span>
                Week of {note.weekStart}
                <em> {note.body}</em>
              </span>
              <span>{note.recipientCount} parent{note.recipientCount === 1 ? '' : 's'}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" className="ms-led-secondary" disabled={busy} onClick={() => void refresh()}>
        Refresh
      </button>
    </CtrlPage>
  );
}
