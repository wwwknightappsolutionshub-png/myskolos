'use client';

import { FormEvent, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Alert, SelectMenu } from '@myskolos/ui';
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

type DayMark = { school: boolean; holiday: boolean; term: boolean };

export function CalendarClient({ roles }: { roles: string[] }) {
  const uid = useId();
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [terms, setTerms] = useState<TermMark[]>([]);
  const [canWrite, setCanWrite] = useState(
    roles.includes('school_admin') || roles.includes('accounts') || roles.includes('bursar') || roles.includes('teacher'),
  );
  const [mainTab, setMainTab] = useState<'calendar' | 'events' | 'holidays'>('calendar');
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
  const dayMarks = useMemo(() => {
    const map = new Map<string, DayMark>();
    const ensure = (iso: string): DayMark => {
      const existing = map.get(iso);
      if (existing) return existing;
      const next: DayMark = { school: false, holiday: false, term: false };
      map.set(iso, next);
      return next;
    };
    for (const e of events) {
      const end = e.endsOn ?? e.eventDate;
      const d = parseIso(e.eventDate);
      const last = parseIso(end);
      for (let t = new Date(d); t <= last; t.setDate(t.getDate() + 1)) ensure(toIso(t)).school = true;
    }
    for (const h of holidays) {
      if (h.hidden) continue;
      const d = parseIso(h.startsOn);
      const last = parseIso(h.endsOn);
      for (let t = new Date(d); t <= last; t.setDate(t.getDate() + 1)) ensure(toIso(t)).holiday = true;
    }
    for (const t of terms) ensure(t.eventDate).term = true;
    return map;
  }, [events, holidays, terms]);

  const visibleHolidays = useMemo(() => holidays.filter((h) => !h.hidden).length, [holidays]);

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

  function goToToday() {
    const iso = todayIso();
    setSelected(iso);
    const d = parseIso(iso);
    setCursor({ year: d.getFullYear(), month: d.getMonth() });
    setMainTab('calendar');
    setView('month');
  }

  function renderDots(iso: string) {
    const marks = dayMarks.get(iso);
    if (!marks || (!marks.school && !marks.holiday && !marks.term)) return null;
    return (
      <span className="ms-cal-dots" aria-hidden="true">
        {marks.term ? <i className="is-term" /> : null}
        {marks.holiday ? <i className="is-holiday" /> : null}
        {marks.school ? <i className="is-school" /> : null}
      </span>
    );
  }

  const periodLabel =
    from && to ? `${prettyDay(from)} – ${prettyDay(to)}` : 'Loading period…';

  return (
    <div className="ms-cal-workspace">
      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="ms-transport-link" onClick={() => setError(null)}>
            Dismiss
          </button>
        </Alert>
      ) : null}

      <div className="ms-cal-kpis" aria-label="Calendar summary">
        <div className="ms-cal-kpi">
          <strong>{events.length}</strong>
          <span>School events</span>
        </div>
        <div className="ms-cal-kpi">
          <strong>{visibleHolidays}</strong>
          <span>Holidays shown</span>
        </div>
        <div className="ms-cal-kpi">
          <strong>{terms.length}</strong>
          <span>Term dates</span>
        </div>
      </div>

      <div className="ms-cal-main-tabs" role="tablist" aria-label="Calendar sections">
        <button
          type="button"
          role="tab"
          id={`${uid}-tab-cal`}
          className="ms-cal-main-tab"
          aria-selected={mainTab === 'calendar'}
          aria-controls={`${uid}-panel-cal`}
          onClick={() => setMainTab('calendar')}
        >
          Calendar
        </button>
        <button
          type="button"
          role="tab"
          id={`${uid}-tab-events`}
          className="ms-cal-main-tab"
          aria-selected={mainTab === 'events'}
          aria-controls={`${uid}-panel-events`}
          onClick={() => setMainTab('events')}
        >
          School events
        </button>
        <button
          type="button"
          role="tab"
          id={`${uid}-tab-hols`}
          className="ms-cal-main-tab"
          aria-selected={mainTab === 'holidays'}
          aria-controls={`${uid}-panel-hols`}
          onClick={() => setMainTab('holidays')}
        >
          Public holidays
        </button>
      </div>

      <div
        role="tabpanel"
        id={`${uid}-panel-cal`}
        className="ms-cal-main-panel"
        aria-labelledby={`${uid}-tab-cal`}
        hidden={mainTab !== 'calendar'}
      >
        {mainTab === 'calendar' ? (
          <section className="ms-cal-panel" aria-labelledby={`${uid}-cal-title`}>
            <header className="ms-cal-panel-head">
              <div>
                <p className="ms-cal-kicker">Planner</p>
                <h2 id={`${uid}-cal-title`}>Calendar view</h2>
              </div>
              <p className="ms-cal-period">{periodLabel}</p>
            </header>

            <div className="ms-cal-toolbar">
              <div className="ms-cal-view-tabs" role="group" aria-label="Calendar layout">
                <button type="button" className={view === 'month' ? 'is-on' : ''} onClick={() => setView('month')}>
                  Month
                </button>
                <button type="button" className={view === 'list' ? 'is-on' : ''} onClick={() => setView('list')}>
                  List
                </button>
              </div>
              <div className="ms-cal-toolbar-actions">
                <button type="button" className="ms-cal-btn-today" onClick={goToToday}>
                  Today
                </button>
                {canWrite ? (
                  <button type="button" className="ms-cal-add" onClick={() => setModal(true)}>
                    + Add event
                  </button>
                ) : null}
              </div>
            </div>

            {view === 'month' ? (
              <div className="ms-cal-month-layout">
                <div>
                  <div className="ms-cal-nav">
                    <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
                      ‹
                    </button>
                    <h3>
                      {MONTHS[cursor.month]} {cursor.year}
                    </h3>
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
                        {renderDots(c.iso)}
                      </button>
                    ))}
                  </div>
                  <div className="ms-cal-legend" aria-hidden="true">
                    <span>
                      <i className="is-school" /> School event
                    </span>
                    <span>
                      <i className="is-holiday" /> Public holiday
                    </span>
                    <span>
                      <i className="is-term" /> Term date
                    </span>
                  </div>
                </div>

                <aside className="ms-cal-agenda" aria-labelledby={`${uid}-agenda`}>
                  <h3 id={`${uid}-agenda`}>Day agenda</h3>
                  <span className="ms-cal-agenda-date">{prettyDay(selected)}</span>
                  {dayItems.school.length === 0 && dayItems.hols.length === 0 && dayItems.tms.length === 0 ? (
                    <p className="ms-cal-agenda-empty">Nothing on this day.</p>
                  ) : (
                    <ul className="ms-cal-agenda-list">
                      {dayItems.tms.map((t) => (
                        <li key={t.id} className="ms-cal-agenda-item">
                          <strong>
                            {t.title}
                            <em className="ms-cal-tag ms-cal-tag--term">Term</em>
                          </strong>
                        </li>
                      ))}
                      {dayItems.hols.map((h) => (
                        <li key={h.code} className="ms-cal-agenda-item">
                          <strong>
                            {h.title}
                            <em className="ms-cal-tag ms-cal-tag--holiday">Holiday</em>
                          </strong>
                        </li>
                      ))}
                      {dayItems.school.map((e) => (
                        <li key={e.id} className="ms-cal-agenda-item">
                          <strong>
                            {e.title}
                            <em className="ms-cal-tag ms-cal-tag--event">Event</em>
                          </strong>
                          {e.body ? <p>{e.body}</p> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </aside>
              </div>
            ) : (
              <div className="ms-cal-list-panel">
                {listGroups.length === 0 ? (
                  <p className="ms-cal-empty">Nothing in this period yet.</p>
                ) : (
                  <div className="ms-cal-list">
                    {listGroups.map((g) => (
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
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        ) : null}
      </div>

      <div
        role="tabpanel"
        id={`${uid}-panel-events`}
        className="ms-cal-main-panel"
        aria-labelledby={`${uid}-tab-events`}
        hidden={mainTab !== 'events'}
      >
        {mainTab === 'events' ? (
          <section className="ms-cal-panel" aria-labelledby={`${uid}-events-title`}>
            <header className="ms-cal-panel-head">
              <div>
                <p className="ms-cal-kicker">Your school</p>
                <h2 id={`${uid}-events-title`}>School events</h2>
              </div>
              {canWrite ? (
                <button type="button" className="ms-cal-add" onClick={() => setModal(true)}>
                  + Add event
                </button>
              ) : null}
            </header>
            <p className="ms-cal-lede">
              Events you create here are visible to staff, parents and students in this school. Use categories to
              distinguish exams, sports and meetings.
            </p>
            {events.length === 0 ? (
              <p className="ms-cal-empty">No events added for this period yet.</p>
            ) : (
              <ul className="ms-cal-events-grid">
                {events.map((e) => (
                  <li key={e.id} className="ms-cal-event-card">
                    <strong>{e.title}</strong>
                    <span>{prettyRange(e.eventDate, e.endsOn ?? e.eventDate)}</span>
                    {e.body ? <p>{e.body}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>

      <div
        role="tabpanel"
        id={`${uid}-panel-hols`}
        className="ms-cal-main-panel"
        aria-labelledby={`${uid}-tab-hols`}
        hidden={mainTab !== 'holidays'}
      >
        {mainTab === 'holidays' ? (
          <section className="ms-cal-panel" aria-labelledby={`${uid}-hols-title`}>
            <header className="ms-cal-panel-head">
              <div>
                <p className="ms-cal-kicker">National calendar</p>
                <h2 id={`${uid}-hols-title`}>Public holidays</h2>
              </div>
            </header>
            <p className="ms-cal-lede">
              Dates are set nationally. You can hide a holiday for your school if you stay open that day — the date
              cannot be edited here.
            </p>
            {holidays.length === 0 ? (
              <p className="ms-cal-empty">No public holidays in this period.</p>
            ) : (
              <div className="ms-cal-hols-wrap">
                {holidays.map((h) => (
                  <div key={h.code} className={`ms-cal-hol${h.hidden ? ' is-hidden' : ''}`}>
                    <div>
                      <strong>
                        {h.title}
                        {h.expected ? <em className="ms-cal-tag ms-cal-tag--expected">Expected</em> : null}
                        {h.hidden ? <em className="ms-cal-tag ms-cal-tag--hidden">Hidden</em> : null}
                      </strong>
                      <span>{prettyRange(h.startsOn, h.endsOn)}</span>
                    </div>
                    {canWrite ? (
                      h.hidden ? (
                        <button
                          type="button"
                          className="ms-cal-hide ms-cal-show"
                          onClick={() => void showHoliday(h.code)}
                        >
                          Show
                        </button>
                      ) : (
                        <button type="button" className="ms-cal-hide" onClick={() => void hideHoliday(h.code)}>
                          Hide
                        </button>
                      )
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}
      </div>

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
                  <SelectMenu className="ms-input" name="category" defaultValue="event" options={[{ value: "event", label: "Event" }, { value: "exam", label: "Exam" }, { value: "sports", label: "Sports" }, { value: "meeting", label: "Meeting" }, { value: "other", label: "Other" }]} />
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
