'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type SchoolEvent = {
  id: string;
  title: string;
  body: string;
  eventDate: string;
  endsOn?: string;
  category?: string;
};
type Holiday = {
  code: string;
  title: string;
  startsOn: string;
  endsOn: string;
  expected: boolean;
  hidden?: boolean;
};
type TermMark = { id: string; title: string; eventDate: string; kind: 'begins' | 'ends' };

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function prettyDay(iso: string): string {
  return parseIso(iso).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function prettyRange(from: string, to: string): string {
  if (from === to) return prettyDay(from);
  return `${prettyDay(from)} – ${prettyDay(to)}`;
}

function monthCells(year: number, month: number): Array<{ iso: string; inMonth: boolean; day: number }> {
  const first = new Date(year, month, 1);
  const startOffset = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - startOffset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return { iso: toIso(d), inMonth: d.getMonth() === month, day: d.getDate() };
  });
}

function covers(start: string, end: string, day: string): boolean {
  return start <= day && end >= day;
}

export function CalendarClient({ roles }: { roles: string[] }) {
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [terms, setTerms] = useState<TermMark[]>([]);
  const [canWrite, setCanWrite] = useState(
    roles.includes('school_admin') || roles.includes('accounts') || roles.includes('bursar') || roles.includes('teacher'),
  );
  const [view, setView] = useState<'month' | 'list'>('month');
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [selected, setSelected] = useState(todayIso());
  const [modal, setModal] = useState(false);
  const [showWeb, setShowWeb] = useState(false);
  const [askReply, setAskReply] = useState(false);

  const applyPack = (body: {
    from?: string;
    to?: string;
    canWrite?: boolean;
    events?: SchoolEvent[];
    holidays?: Holiday[];
    terms?: TermMark[];
  }) => {
    if (body.from) setFrom(body.from);
    if (body.to) setTo(body.to);
    if (typeof body.canWrite === 'boolean') setCanWrite(body.canWrite);
    setEvents(body.events ?? []);
    setHolidays(body.holidays ?? []);
    setTerms(body.terms ?? []);
  };

  const load = useCallback(async () => {
    const res = await browserApi('/calendar', { method: 'GET', csrf: false });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Unable to load calendar');
      return;
    }
    applyPack((await res.json()) as Parameters<typeof applyPack>[0]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const cells = useMemo(() => monthCells(cursor.year, cursor.month), [cursor]);
  const marked = useMemo(() => {
    const set = new Set<string>();
    for (const e of events) {
      const end = e.endsOn ?? e.eventDate;
      const d = parseIso(e.eventDate);
      const last = parseIso(end);
      for (let t = new Date(d); t <= last; t.setDate(t.getDate() + 1)) set.add(toIso(t));
    }
    for (const h of holidays) {
      if (h.hidden) continue;
      const d = parseIso(h.startsOn);
      const last = parseIso(h.endsOn);
      for (let t = new Date(d); t <= last; t.setDate(t.getDate() + 1)) set.add(toIso(t));
    }
    for (const t of terms) set.add(t.eventDate);
    return set;
  }, [events, holidays, terms]);

  const dayItems = useMemo(() => {
    const school = events.filter((e) => covers(e.eventDate, e.endsOn ?? e.eventDate, selected));
    const hols = holidays.filter((h) => !h.hidden && covers(h.startsOn, h.endsOn, selected));
    const tms = terms.filter((t) => t.eventDate === selected);
    return { school, hols, tms };
  }, [events, holidays, terms, selected]);

  const listGroups = useMemo(() => {
    type Row = { key: string; sort: string; dateLabel: string; title: string; tags: Array<{ label: string; kind: string }> };
    const rows: Row[] = [];
    for (const t of terms) {
      rows.push({
        key: t.id,
        sort: t.eventDate,
        dateLabel: prettyDay(t.eventDate),
        title: t.title,
        tags: [{ label: 'Term', kind: 'term' }],
      });
    }
    for (const h of holidays) {
      if (h.hidden) continue;
      rows.push({
        key: h.code,
        sort: h.startsOn,
        dateLabel: prettyRange(h.startsOn, h.endsOn),
        title: h.title,
        tags: [{ label: 'Public holiday', kind: 'holiday' }, ...(h.expected ? [{ label: 'Expected', kind: 'expected' }] : [])],
      });
    }
    for (const e of events) {
      rows.push({
        key: e.id,
        sort: e.eventDate,
        dateLabel: prettyRange(e.eventDate, e.endsOn ?? e.eventDate),
        title: e.title,
        tags: [{ label: e.category === 'event' || !e.category ? 'Event' : e.category, kind: 'event' }],
      });
    }
    rows.sort((a, b) => a.sort.localeCompare(b.sort) || a.title.localeCompare(b.title));
    const groups: Array<{ month: string; rows: Row[] }> = [];
    for (const row of rows) {
      const d = parseIso(row.sort);
      const month = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
      const last = groups[groups.length - 1];
      if (!last || last.month !== month) groups.push({ month, rows: [row] });
      else last.rows.push(row);
    }
    return groups;
  }, [events, holidays, terms]);

  async function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/calendar', {
      method: 'POST',
      body: JSON.stringify({
        title: fd.get('title'),
        body: fd.get('body') || '',
        eventDate: fd.get('eventDate'),
        endsOn: fd.get('endsOn') || fd.get('eventDate'),
        category: fd.get('category') || 'event',
        showOnWebsite: showWeb,
        askReply,
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not create event');
      return;
    }
    setModal(false);
    setShowWeb(false);
    setAskReply(false);
    await load();
  }

  async function hideHoliday(code: string) {
    const res = await browserApi('/calendar/holidays/hide', {
      method: 'POST',
      body: JSON.stringify({ holidayCode: code }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not hide holiday');
      return;
    }
    applyPack((await res.json()) as Parameters<typeof applyPack>[0]);
  }

  async function showHoliday(code: string) {
    const res = await browserApi('/calendar/holidays/show', {
      method: 'POST',
      body: JSON.stringify({ holidayCode: code }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not restore holiday');
      return;
    }
    applyPack((await res.json()) as Parameters<typeof applyPack>[0]);
  }

  function shiftMonth(delta: number) {
    setCursor((cur) => {
      const d = new Date(cur.year, cur.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  }

  return (
    <div className="ms-cal">
      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="ms-transport-link" onClick={() => setError(null)}>
            Dismiss
          </button>
        </Alert>
      ) : null}
      <div className="ms-cal-tabs">
        <button type="button" className={view === 'month' ? 'is-on' : ''} onClick={() => setView('month')}>
          Month
        </button>
        <button type="button" className={view === 'list' ? 'is-on' : ''} onClick={() => setView('list')}>
          List
        </button>
        {canWrite ? (
          <button type="button" className="ms-cal-add" onClick={() => setModal(true)}>
            + Add event
          </button>
        ) : null}
      </div>

      {view === 'month' ? (
        <>
          <div className="ms-cal-nav">
            <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
              ‹
            </button>
            <h2>
              {MONTHS[cursor.month]} {cursor.year}
            </h2>
            <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)}>
              ›
            </button>
          </div>
          <div className="ms-cal-grid" role="grid" aria-label={`${MONTHS[cursor.month]} ${cursor.year}`}>
            {WEEKDAYS.map((d, i) => (
              <span key={`${d}-${i}`} className="ms-cal-dow">
                {d}
              </span>
            ))}
            {cells.map((c) => (
              <button
                key={c.iso}
                type="button"
                className={`ms-cal-cell${c.inMonth ? '' : ' is-out'}${c.iso === selected ? ' is-on' : ''}${c.iso === todayIso() && c.iso !== selected ? ' is-today' : ''}`}
                onClick={() => setSelected(c.iso)}
              >
                {c.day}
                {marked.has(c.iso) ? <i /> : null}
              </button>
            ))}
          </div>
          <section className="ms-cal-daycard">
            <strong>{prettyDay(selected)}</strong>
            {dayItems.school.length === 0 && dayItems.hols.length === 0 && dayItems.tms.length === 0 ? (
              <p>Nothing on this day.</p>
            ) : (
              <ul>
                {dayItems.tms.map((t) => (
                  <li key={t.id}>{t.title}</li>
                ))}
                {dayItems.hols.map((h) => (
                  <li key={h.code}>{h.title}</li>
                ))}
                {dayItems.school.map((e) => (
                  <li key={e.id}>
                    {e.title}
                    {e.body ? ` · ${e.body}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <div className="ms-cal-list">
          {listGroups.length === 0 ? (
            <p className="ms-led-meta">Nothing in this period yet.</p>
          ) : (
            listGroups.map((g) => (
              <section key={g.month}>
                <h3>{g.month}</h3>
                <div className="ms-cal-listcard">
                  {g.rows.map((row) => (
                    <div key={row.key} className="ms-cal-listrow">
                      <span>{row.dateLabel}</span>
                      <strong>
                        {row.title}
                        {row.tags.map((t) => (
                          <em key={t.kind + t.label} className={`ms-cal-tag ms-cal-tag--${t.kind}`}>
                            {t.label}
                          </em>
                        ))}
                      </strong>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      )}

      <section className="ms-cal-block">
        <h3>Your school’s events</h3>
        {events.length === 0 ? (
          <p>No events added for this period yet.</p>
        ) : (
          <ul>
            {events.map((e) => (
              <li key={e.id}>
                <strong>{prettyRange(e.eventDate, e.endsOn ?? e.eventDate)}</strong> — {e.title}
                {e.body ? ` · ${e.body}` : ''}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ms-cal-block">
        <h3>Public holidays</h3>
        <p>
          Set nationally. You can hide one from your school’s calendar — for example if your school opens that day —
          but its date can’t be changed here.
        </p>
        <div className="ms-cal-hols">
          {holidays.length === 0 ? (
            <p>No public holidays in this period.</p>
          ) : (
            holidays.map((h) => (
              <div key={h.code} className={`ms-cal-hol${h.hidden ? ' is-hidden' : ''}`}>
                <div>
                  <strong>
                    {h.title}
                    {h.expected ? <em className="ms-cal-tag ms-cal-tag--expected">Expected</em> : null}
                    {h.hidden ? <em className="ms-cal-tag ms-cal-tag--hidden">Hidden from your school</em> : null}
                  </strong>
                  <span>{prettyRange(h.startsOn, h.endsOn)}</span>
                </div>
                {canWrite ? (
                  h.hidden ? (
                    <button type="button" className="ms-cal-hide ms-cal-show" onClick={() => void showHoliday(h.code)}>
                      Show
                    </button>
                  ) : (
                    <button type="button" className="ms-cal-hide" onClick={() => void hideHoliday(h.code)}>
                      Hide
                    </button>
                  )
                ) : null}
              </div>
            ))
          )}
        </div>
      </section>

      {modal ? (
        <div className="ms-led-modal-root">
          <button type="button" className="ms-led-modal-backdrop" aria-label="Close" onClick={() => setModal(false)} />
          <div className="ms-led-modal ms-transport-modal" role="dialog" aria-modal="true">
            <div className="ms-led-modal-head">
              <h2>Add an event</h2>
              <button type="button" className="ms-led-modal-close" onClick={() => setModal(false)}>
                Close
              </button>
            </div>
            <div className="ms-led-modal-body">
              <form className="ms-hostel-stack" onSubmit={(e) => void onCreate(e)}>
                <p className="ms-cal-note">Everyone at your school — staff, parents and students — will see this event.</p>
                <label className="ms-field">
                  <span className="ms-label">Title</span>
                  <input className="ms-input" name="title" placeholder="e.g. Inter-house sports" required />
                </label>
                <label className="ms-field">
                  <span className="ms-label">Category</span>
                  <select className="ms-input" name="category" defaultValue="event">
                    <option value="event">Event</option>
                    <option value="exam">Exam</option>
                    <option value="sports">Sports</option>
                    <option value="meeting">Meeting</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <div className="ms-hostel-datetime">
                  <label className="ms-field">
                    <span className="ms-label">Start date</span>
                    <input className="ms-input" type="date" name="eventDate" defaultValue={selected} required />
                  </label>
                  <label className="ms-field">
                    <span className="ms-label">End date</span>
                    <input className="ms-input" type="date" name="endsOn" defaultValue={selected} required />
                  </label>
                </div>
                <label className="ms-field">
                  <span className="ms-label">Details (optional)</span>
                  <textarea className="ms-input" name="body" rows={3} />
                </label>
                <label className="ms-field ms-medics-check">
                  <input type="checkbox" checked={showWeb} onChange={(e) => setShowWeb(e.target.checked)} />
                  <span>
                    Show on the school website
                    <small className="ms-led-meta">Anyone on the internet can see it on your school’s page until the event is over.</small>
                  </span>
                </label>
                <label className="ms-field ms-medics-check">
                  <input type="checkbox" checked={askReply} onChange={(e) => setAskReply(e.target.checked)} />
                  <span>
                    Ask families to reply
                    <small className="ms-led-meta">Parents answer Yes, No or Maybe in the portal and the app.</small>
                  </span>
                </label>
                <div className="ms-led-modal-actions">
                  <button type="button" className="ms-led-secondary" onClick={() => setModal(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="ms-led-primary">
                    Add event
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
