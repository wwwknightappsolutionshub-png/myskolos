import Link from 'next/link';
import { briefGreeting } from '@/lib/greeting';

export type AdminBriefOverview = {
  studentsActive: number;
  brief: {
    academicYearName: string | null;
    termName: string | null;
    enrolled: number;
    enrolledPrior: number | null;
    staffActive: number;
    classesActive: number;
    classesMarkedToday: number;
    studentsInvoicedThisTerm: number;
    attendanceLastMarked: string | null;
    paymentLastRecorded: string | null;
    invoicedKobo: number;
    collectedKobo: number;
    outstandingKobo: number;
    unpaidInvoiceCount: number;
    pendingInvites: number;
    classesMissingFormTeacher: number;
    byClass: Array<{ className: string; invoicedKobo: number; collectedKobo: number }>;
    attendanceWeeks: Array<{ weekStart: string; sessions: number }>;
  };
};

type SetupItem = {
  code: string;
  title: string;
  status: 'complete' | 'incomplete' | 'deferred';
  requiredForPilot: boolean;
};

function naira(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function clock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function whenLabel(iso: string | null): string {
  if (!iso) return 'never';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function AdminBrief({
  displayName,
  schoolName,
  overview,
  checklist,
  sosBanner,
  openDisputes = [],
}: {
  displayName: string;
  schoolName: string;
  overview: AdminBriefOverview;
  checklist: SetupItem[];
  sosBanner?: string | null;
  openDisputes?: Array<{
    ticketNumber: string;
    staffName: string;
    runNumber: string;
    reason: string;
  }>;
}) {
  const brief = overview.brief;
  const required = checklist.filter((c) => c.requiredForPilot);
  const done = required.filter((c) => c.status === 'complete').length;
  const setupPct = required.length ? Math.round((done / required.length) * 100) : 100;
  const nextSetup = checklist.find((c) => c.status !== 'complete');
  const collectedPct =
    brief.invoicedKobo <= 0 ? 0 : Math.min(100, Math.round((brief.collectedKobo / brief.invoicedKobo) * 100));
  const enrolledDelta =
    brief.enrolledPrior == null
      ? 'No prior term to compare'
      : brief.enrolled === brief.enrolledPrior
        ? 'Same as last year'
        : brief.enrolled > brief.enrolledPrior
          ? `Up from ${brief.enrolledPrior} last year`
          : `Down from ${brief.enrolledPrior} last year`;
  const marked = brief.classesMarkedToday;
  const classes = brief.classesActive;
  const noRegisterToday = marked === 0;
  const needs: Array<{ href: string; label: string; count: number }> = [];
  if (brief.unpaidInvoiceCount > 0) {
    needs.push({ href: '/app/fees', label: 'Overdue invoices', count: brief.unpaidInvoiceCount });
  }
  if (brief.pendingInvites > 0) {
    needs.push({ href: '/app/users', label: 'Pending staff invitations', count: brief.pendingInvites });
  }
  const setupOpen = checklist.filter((c) => c.requiredForPilot && c.status !== 'complete').length;
  if (setupOpen > 0) {
    needs.push({ href: '/app/setup', label: 'Term setup issues to fix', count: setupOpen });
  }
  if (brief.classesMissingFormTeacher > 0) {
    needs.push({
      href: '/app/assignments',
      label: 'Classes without a form teacher',
      count: brief.classesMissingFormTeacher,
    });
  }
  if (openDisputes.length > 0) {
    needs.push({
      href: '/app/payroll',
      label: 'Open payslip deduction disputes',
      count: openDisputes.length,
    });
  }
  const maxWeek = Math.max(1, ...brief.attendanceWeeks.map((w) => w.sessions));

  return (
    <div className="ms-brief">
      {sosBanner ? <p className="ms-brief-sos">{sosBanner}</p> : null}
      <section className="ms-brief-hero">
        <div className="ms-brief-hero-copy">
          <p className="ms-brief-live">
            Live as of {clock()}
            {brief.termName ? <span>{brief.termName}</span> : null}
          </p>
          <h1>{briefGreeting(displayName)}</h1>
          <p className="ms-brief-sub">
            Here is your daily administrative brief for{' '}
            <strong className="ms-brief-school">{schoolName}</strong>.
          </p>
          <div className="ms-brief-hero-row">
            <Link className="ms-brief-setup" href={nextSetup ? '/app/setup' : '/app/setup'}>
              <SetupRing percent={setupPct} />
              <span>
                <strong>School setup</strong>
                <em>{setupPct}% done</em>
                {nextSetup ? <small>Next: {nextSetup.title}</small> : <small>Setup is complete</small>}
              </span>
            </Link>
            <div className="ms-brief-actions">
              <Link className="ms-brief-btn" href="/app/fees">
                Record Fee
              </Link>
              <Link className="ms-brief-btn" href="/app/reports">
                Insights
              </Link>
              <Link className="ms-brief-btn ms-brief-btn--primary" href="/app/students">
                Add Student
              </Link>
            </div>
          </div>
        </div>
        <div className="ms-brief-art" aria-hidden="true">
          <BookArt />
        </div>
      </section>

      <section className="ms-brief-kpis">
        <article className="ms-brief-kpi">
          <header>
            <span>Enrolled</span>
            <PeopleIcon />
          </header>
          <strong>{brief.enrolled}</strong>
          <p>{enrolledDelta}</p>
          <small>Pupils on the active register</small>
        </article>
        <article className="ms-brief-kpi ms-brief-kpi--fees">
          <header>
            <span>Fees collected</span>
            <WalletIcon />
          </header>
          <strong>{naira(brief.collectedKobo)}</strong>
          <p>
            {collectedPct}% of {naira(brief.invoicedKobo)} billed
          </p>
          <div className="ms-brief-bar" aria-hidden="true">
            <span style={{ width: `${collectedPct}%` }} />
          </div>
        </article>
        <article className={`ms-brief-kpi${noRegisterToday ? ' ms-brief-kpi--warn' : ''}`}>
          <header>
            <span>Attendance today</span>
            <CalIcon />
          </header>
          <strong>{noRegisterToday ? '—' : `${marked}`}</strong>
          <p>{noRegisterToday ? 'No register taken yet today' : `${marked} class${marked === 1 ? '' : 'es'} marked`}</p>
          <small>
            {marked} of {classes} classes marked
          </small>
        </article>
        <article className="ms-brief-kpi">
          <header>
            <span>Outstanding</span>
            <DocIcon />
          </header>
          <strong>{naira(brief.outstandingKobo)}</strong>
          <p>
            {brief.unpaidInvoiceCount} in arrears
          </p>
          <small>Across issued, unpaid invoices</small>
        </article>
      </section>

      <section className="ms-brief-mid">
        <article className="ms-brief-card">
          <h2>Collection by class level</h2>
          <p>Fees billed vs. collected this term, by class level.</p>
          {brief.byClass.length === 0 ? (
            <p className="ms-brief-empty">No invoices issued this term yet.</p>
          ) : (
            <div className="ms-brief-classchart">
              {brief.byClass.map((row) => {
                const max = Math.max(1, ...brief.byClass.map((c) => c.invoicedKobo));
                return (
                  <div key={row.className} className="ms-brief-classrow">
                    <span>{row.className}</span>
                    <div>
                      <i style={{ width: `${Math.round((row.invoicedKobo / max) * 100)}%` }} />
                      <b style={{ width: `${Math.round((row.collectedKobo / max) * 100)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>
        <article className="ms-brief-card">
          <div className="ms-brief-needs-head">
            <h2>Needs you today</h2>
            <span>{needs.length} item{needs.length === 1 ? '' : 's'}</span>
          </div>
          <p>Overdue invoices, pending approvals, and staff invitations that need action.</p>
          {needs.length === 0 ? (
            <p className="ms-brief-empty">Nothing needs you today.</p>
          ) : (
            <ul className="ms-brief-needs">
              {needs.map((n) => (
                <li key={n.href + n.label}>
                  <Link href={n.href}>
                    {n.label}
                    <em>{n.count}</em>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>

      <section className="ms-brief-bottom">
        <article className="ms-brief-card">
          <h2>School profile</h2>
          <dl className="ms-brief-profile">
            <div>
              <dt>Academic year</dt>
              <dd>{brief.academicYearName ?? '—'}</dd>
            </div>
            <div>
              <dt>Current term</dt>
              <dd>{brief.termName ?? '—'}</dd>
            </div>
            <div>
              <dt>Staff</dt>
              <dd>{brief.staffActive}</dd>
            </div>
            <div>
              <dt>Active classes</dt>
              <dd>{brief.classesActive}</dd>
            </div>
            <div>
              <dt>Classes marked today</dt>
              <dd>
                {brief.classesMarkedToday} of {brief.classesActive}
              </dd>
            </div>
            <div>
              <dt>Students invoiced this term</dt>
              <dd>
                {brief.studentsInvoicedThisTerm} of {brief.enrolled || overview.studentsActive}
              </dd>
            </div>
            <div>
              <dt>Attendance last marked</dt>
              <dd>{whenLabel(brief.attendanceLastMarked)}</dd>
            </div>
            <div>
              <dt>Payment last recorded</dt>
              <dd>{whenLabel(brief.paymentLastRecorded)}</dd>
            </div>
          </dl>
        </article>
        <article className="ms-brief-card">
          <h2>Attendance, last eight weeks</h2>
          <p>Weeks with no register taken are left blank, not drawn as zero.</p>
          <div className="ms-brief-weeks" role="img" aria-label="Registers taken in the last eight weeks">
            {brief.attendanceWeeks.map((w) => (
              <div key={w.weekStart} className="ms-brief-week">
                {w.sessions > 0 ? (
                  <span style={{ height: `${Math.max(12, Math.round((w.sessions / maxWeek) * 72))}%` }} />
                ) : (
                  <i />
                )}
              </div>
            ))}
          </div>
        </article>
      </section>
    </div>
  );
}

function SetupRing({ percent }: { percent: number }) {
  const r = 16;
  const c = 2 * Math.PI * r;
  const dash = (percent / 100) * c;
  return (
    <svg viewBox="0 0 40 40" width="44" height="44" aria-hidden="true">
      <circle cx="20" cy="20" r={r} fill="none" stroke="#d5dee8" strokeWidth="5" />
      <circle
        cx="20"
        cy="20"
        r={r}
        fill="none"
        stroke="#007ea7"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${c}`}
        transform="rotate(-90 20 20)"
      />
    </svg>
  );
}

function BookArt() {
  return (
    <svg viewBox="0 0 220 160" width="220" height="160">
      <circle cx="168" cy="28" r="18" fill="#007ea7" opacity="0.35" />
      <path d="M40 128c18-34 48-52 92-48 28 2 50 16 70 40" fill="none" stroke="#c5d8e6" strokeWidth="18" strokeLinecap="round" />
      <path d="M52 118c22-22 54-30 92-18" fill="none" stroke="#e4eef5" strokeWidth="10" strokeLinecap="round" />
      <g transform="translate(78 38)">
        <path d="M8 18c18-10 40-10 58 0v62c-18-8-40-8-58 0z" fill="#00203f" />
        <path d="M66 18c18 10 30 12 40 10v62c-12 4-24 0-40-10z" fill="#004e89" />
        <path d="M66 18v62" stroke="#007ea7" strokeWidth="4" />
        <path d="M24 40h28M24 52h22" stroke="#d5eaf3" strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function PeopleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle cx="9" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M4 18c1.2-3 3.2-4.5 5-4.5S12.8 15 14 18" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="16.5" cy="9" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M15 18c.6-2 1.8-3.2 3.4-3.2 1.4 0 2.5.8 3.1 2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function WalletIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <rect x="3" y="6" width="18" height="13" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M3 10h18" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function CalIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 3.5v3M16 3.5v3M3.5 10h17" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function DocIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M7 3.5h7l5 5V20a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 20V5A1.5 1.5 0 0 1 7 3.5z" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M14 3.5V9h5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}
