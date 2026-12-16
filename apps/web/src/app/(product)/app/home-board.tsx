import Link from 'next/link';

export type HomeMarkCounts = {
  present: number;
  late: number;
  absent: number;
  excused: number;
};

export type HomeBoardData = {
  pupils: number;
  attendanceToday: HomeMarkCounts & { attendedPercent: number | null };
  homeworkDue: number;
  openBehaviourIncidents: number | null;
  behaviourConductPercent: number | null;
  onTrackPercent: number | null;
  achievingTargetPercent: number | null;
  attendanceLinePercent: number;
  attendanceTodayLabel: 'Excellent' | 'On Track' | 'Needs attention' | null;
  weeks: Array<HomeMarkCounts & { weekStart: string }>;
  previousTermName: string | null;
  previousTermWeeks: Array<HomeMarkCounts & { weekStart: string }>;
  classes: Array<{ className: string; levelName: string | null; enrolled: number; issuedAverage: number | null }>;
  subjects: Array<{ subjectName: string; averagePercent: number; cards: number }>;
  events: Array<{ title: string; eventDate: string }>;
};

type Note = { title: string; createdAt: string; href: string | null };

function marked(row: HomeMarkCounts): number {
  return row.present + row.late + row.absent + row.excused;
}

function weekLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function priorSummary(weeks: HomeBoardData['previousTermWeeks']): string {
  const totals = weeks.reduce(
    (sum, week) => ({
      present: sum.present + week.present,
      late: sum.late + week.late,
      absent: sum.absent + week.absent,
      excused: sum.excused + week.excused,
    }),
    { present: 0, late: 0, absent: 0, excused: 0 },
  );
  const all = marked(totals);
  if (all === 0) return 'No marks were saved in that term.';
  const attended = totals.present + totals.late + totals.excused;
  const percent = Math.round((attended / all) * 1000) / 10;
  return `${percent}% of ${all} marks were present, late, or excused.`;
}

export function HomeBoardView({
  audience,
  home,
  notifications,
}: {
  audience: 'admin' | 'teacher';
  home: HomeBoardData;
  notifications: Note[];
}) {
  const today = home.attendanceToday;
  const todayMarked = marked(today);
  const maxWeek = Math.max(1, ...home.weeks.map((week) => marked(week)));
  const actions =
    audience === 'admin'
      ? [
          { href: '/app/students', label: 'Students' },
          { href: '/app/attendance', label: 'Attendance' },
          { href: '/app/reports', label: 'Reports' },
          { href: '/app/messages', label: 'Messages' },
          { href: '/app/fees', label: 'Fees' },
        ]
      : [
          { href: '/app/attendance', label: 'Attendance' },
          { href: '/app/homework', label: 'Homework' },
          { href: '/app/behaviour', label: 'Behaviour' },
          { href: '/app/messages', label: 'Messages' },
          { href: '/app/calendar', label: 'Calendar' },
        ];

  return (
    <section className="ms-home" aria-label={audience === 'admin' ? 'School overview' : 'Your classes'}>
      <div className="ms-home-kpis">
        <article>
          <span>Pupils</span>
          <strong>{home.pupils}</strong>
          <p>{audience === 'admin' ? 'Enrolled this year' : 'Enrolled in your form classes'}</p>
        </article>
        <article>
          <span>Attendance</span>
          <strong>{today.attendedPercent == null ? '—' : `${today.attendedPercent}%`}</strong>
          <p>
            {home.attendanceTodayLabel
              ? `${home.attendanceTodayLabel} (line ${home.attendanceLinePercent}%)`
              : todayMarked === 0
                ? 'No marks saved today'
                : `${today.present} present, ${today.late} late, ${today.absent} absent, ${today.excused} excused`}
          </p>
        </article>
        {home.onTrackPercent != null ? (
          <article>
            <span>On track</span>
            <strong>{home.onTrackPercent}%</strong>
            <p>Pupils at or above the attendance line this term</p>
          </article>
        ) : null}
        {home.achievingTargetPercent != null ? (
          <article>
            <span>Achieving target</span>
            <strong>{home.achievingTargetPercent}%</strong>
            <p>Issued report averages at or above the attendance line</p>
          </article>
        ) : null}
        <article>
          <span>Homework due</span>
          <strong>{home.homeworkDue}</strong>
          <p>Published tasks due in the next 7 days</p>
        </article>
        {home.behaviourConductPercent != null ? (
          <article>
            <span>Behaviour conduct</span>
            <strong>{home.behaviourConductPercent}%</strong>
            <p>Enrolled pupils with no open behaviour incident</p>
          </article>
        ) : home.openBehaviourIncidents == null ? null : (
          <article>
            <span>Open behaviour</span>
            <strong>{home.openBehaviourIncidents}</strong>
            <p>{audience === 'admin' ? 'Open incidents in this school' : 'Open incidents you created or were assigned'}</p>
          </article>
        )}
      </div>

      <div className="ms-home-grid">
        <article className="ms-home-card">
          <h2>Attendance, last five weeks</h2>
          <p>Each bar is saved marks. Excused stays separate from absent. Weeks with no register are blank.</p>
          <div className="ms-home-legend">
            <span><i className="ms-home-swatch ms-home-swatch-present" /> Present</span>
            <span><i className="ms-home-swatch ms-home-swatch-late" /> Late</span>
            <span><i className="ms-home-swatch ms-home-swatch-excused" /> Excused</span>
            <span><i className="ms-home-swatch ms-home-swatch-absent" /> Absent</span>
          </div>
          <div className="ms-home-weeks" role="img" aria-label="Attendance marks for the last five weeks">
            {home.weeks.map((week) => {
              const total = marked(week);
              return (
                <div key={week.weekStart} className="ms-home-week">
                  <div className="ms-home-stack">
                    {total === 0 ? (
                      <i />
                    ) : (
                      <>
                        <b className="ms-home-swatch-present" style={{ height: `${(week.present / maxWeek) * 100}%` }} />
                        <b className="ms-home-swatch-late" style={{ height: `${(week.late / maxWeek) * 100}%` }} />
                        <b className="ms-home-swatch-excused" style={{ height: `${(week.excused / maxWeek) * 100}%` }} />
                        <b className="ms-home-swatch-absent" style={{ height: `${(week.absent / maxWeek) * 100}%` }} />
                      </>
                    )}
                  </div>
                  <span>{weekLabel(week.weekStart)}</span>
                </div>
              );
            })}
          </div>
          <p className="ms-home-note">
            {home.previousTermName
              ? `Previous term ${home.previousTermName}: ${priorSummary(home.previousTermWeeks)}`
              : 'No previous term is on record.'}
          </p>
        </article>

        <article className="ms-home-card">
          <div className="ms-home-card-head">
            <h2>Upcoming events</h2>
            <Link href="/app/calendar">View calendar</Link>
          </div>
          {home.events.length === 0 ? (
            <p className="ms-home-empty">No upcoming events on the school calendar.</p>
          ) : (
            <ul className="ms-home-list">
              {home.events.map((event) => (
                <li key={`${event.eventDate}-${event.title}`}>
                  <strong>{event.title}</strong>
                  <span>{weekLabel(event.eventDate)}</span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>

      <div className="ms-home-grid">
        <article className="ms-home-card">
          <h2>Classes</h2>
          <p>KG to SSS names come from the school’s own class list. Averages use issued report cards only.</p>
          {home.classes.length === 0 ? (
            <p className="ms-home-empty">No enrolled class is in this view.</p>
          ) : (
            <table className="ms-home-table">
              <thead>
                <tr>
                  <th scope="col">Level</th>
                  <th scope="col">Class</th>
                  <th scope="col">Enrolled</th>
                  <th scope="col">Issued average</th>
                </tr>
              </thead>
              <tbody>
                {home.classes.map((row) => (
                  <tr key={row.className}>
                    <td>{row.levelName ?? '—'}</td>
                    <td>{row.className}</td>
                    <td>{row.enrolled}</td>
                    <td>{row.issuedAverage == null ? 'Not issued' : `${row.issuedAverage}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </article>
        <article className="ms-home-card">
          <h2>Issued subject averages</h2>
          {home.subjects.length === 0 ? (
            <p className="ms-home-empty">No issued report cards yet, so there is no subject average.</p>
          ) : (
            <ul className="ms-home-subjects">
              {home.subjects.map((subject) => (
                <li key={subject.subjectName}>
                  <span>{subject.subjectName}</span>
                  <div>
                    <b style={{ width: `${Math.max(0, Math.min(100, subject.averagePercent))}%` }} />
                  </div>
                  <em>{subject.averagePercent}%</em>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>

      <div className="ms-home-grid">
        <article className="ms-home-card">
          <h2>Quick actions</h2>
          <div className="ms-home-actions">
            {actions.map((action) => (
              <Link key={action.href} href={action.href}>
                {action.label}
              </Link>
            ))}
          </div>
        </article>
        <article className="ms-home-card">
          <div className="ms-home-card-head">
            <h2>Latest notifications</h2>
            <Link href="/app/notifications">View all</Link>
          </div>
          {notifications.length === 0 ? (
            <p className="ms-home-empty">No notifications are waiting.</p>
          ) : (
            <ul className="ms-home-list">
              {notifications.map((note) => (
                <li key={`${note.createdAt}-${note.title}`}>
                  {note.href ? <Link href={note.href}>{note.title}</Link> : <strong>{note.title}</strong>}
                  <span>{weekLabel(note.createdAt.slice(0, 10))}</span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </section>
  );
}
