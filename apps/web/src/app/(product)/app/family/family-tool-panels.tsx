import {
  HomeworkSubmit,
  LeaveRequestButton,
  LoanRequestButton,
  ParentPinCheckout,
  PaystackFeePayButton,
  PickupForm,
  RemovePickup,
  ResultPinForm,
} from '../portal/family-tools-client';
import type { FamilyPanelId } from '@/lib/family-tools';

export type ChildTools = {
  attendancePattern: { present: number; absent: number; late: number; total: number };
  timetable: {
    published: boolean;
    bell: { periods: Array<{ id: string; name: string; startsAt: string; endsAt: string }> } | null;
    slots: Array<{
      bellPeriodId: string;
      weekday: number;
      activityLabel: string | null;
      subjectName?: string | null;
      teacherName?: string | null;
      coverTeacherName?: string | null;
      roomName?: string | null;
    }>;
  };
  calendar: {
    events: Array<{ id: string; title: string; eventDate: string; category: string }>;
    holidays: Array<{ code: string; title: string; startsOn: string; hidden?: boolean }>;
    terms: Array<{ id: string; title: string; eventDate: string }>;
  };
  documents: Array<{ id: string; title: string; filename: string }>;
  contact: {
    formTeacher: { displayName: string; jobTitle: string } | null;
    school: { name: string; phone: string | null; email: string | null };
  };
  pickup: Array<{
    id: string;
    fullName: string;
    phone: string | null;
    relationship: string;
    allowed: boolean;
  }>;
  hostel: {
    boarders: Array<{ hostelId: string }>;
    leaveOuts?: Array<{
      id: string;
      startsOn: string;
      endsOn: string;
      status: string;
      reason: string;
    }>;
  };
  transport: {
    assigned: boolean;
    route: { name: string; pickupTime: string | null; dropoffTime: string | null } | null;
    todayScans: Array<{ leg: string; action: string }>;
  };
  library: Array<{
    id: string;
    title: string;
    accession: string;
    dueOn: string;
    returnedOn: string | null;
    fineKobo: number;
    outstanding: boolean;
  }>;
  homework: Array<{
    id: string;
    title: string;
    body: string;
    dueOn: string;
    submitted: boolean;
    missing: boolean;
  }>;
  learning: Array<{ id: string; title: string; subjectName: string; excerpt: string }>;
  pricePack: {
    enabled: boolean;
    items: Array<{
      name: string;
      size: string;
      sellingPriceKobo: number;
      available: boolean;
      pack: string;
    }>;
  };
  isBoarder?: boolean;
  leaveRequests?: Array<{
    id: string;
    leaveOn: string;
    leaveAt: string;
    comments: string;
    status: string;
  }>;
  libraryRequests?: Array<{
    id: string;
    title: string;
    comments: string;
    status: string;
    createdAt: string;
  }>;
  bills?: Array<{
    invoice: {
      id: string;
      invoiceNumber: string;
      dueOn: string;
      outstandingKobo: number;
      settlement: string;
    };
    receipts: Array<{ receiptNumber: string; paidOn: string; amountKobo: number }>;
  }>;
  today?: {
    latestReport: { versionNo: number; publishedAt: string | null } | null;
  };
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}₦${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, '0')}`;
}

function pillTone(value: string): 'ok' | 'mid' | 'warn' | 'neutral' {
  const s = value.toLowerCase();
  if (['present', 'paid', 'available', 'active', 'accepted', 'allowed'].includes(s)) return 'ok';
  if (['late', 'partial', 'excused', 'open'].includes(s)) return 'mid';
  if (
    ['absent', 'unpaid', 'inactive', 'withdrawn', 'out of stock', 'declined', 'blocked'].includes(s)
  )
    return 'warn';
  return 'neutral';
}

function Pill({ value }: { value: string }) {
  return <span className={`ms-child-pill ms-child-pill--${pillTone(value)}`}>{value}</span>;
}

export function FamilyToolPanels({
  tools,
  studentId,
  studentName,
  panels,
}: {
  tools: ChildTools;
  studentId: string;
  studentName: string;
  panels: FamilyPanelId[];
}) {
  return (
    <>
      {panels.map((panel) => (
        <FamilyPanel
          key={panel}
          panel={panel}
          tools={tools}
          studentId={studentId}
          studentName={studentName}
        />
      ))}
    </>
  );
}

function FamilyPanel({
  panel,
  tools,
  studentId,
  studentName,
}: {
  panel: FamilyPanelId;
  tools: ChildTools;
  studentId: string;
  studentName: string;
}) {
  if (panel === 'timetable') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-tt">
        <div className="ms-about-card-head">
          <h3 id="portal-tt">This week&apos;s timetable</h3>
        </div>
        {!tools.timetable.published || !tools.timetable.bell ? (
          <p className="ms-about-empty">No published class timetable for the current term.</p>
        ) : (
          <div className="ms-child-tt" role="table" aria-label="Published class week">
            <div className="ms-child-tt-row ms-child-tt-head" role="row">
              <span>Period</span>
              {WEEKDAYS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
            {tools.timetable.bell.periods.map((period) => (
              <div key={period.id} className="ms-child-tt-row" role="row">
                <span>
                  {period.name}
                  <em>
                    {String(period.startsAt).slice(0, 5)}–{String(period.endsAt).slice(0, 5)}
                  </em>
                </span>
                {WEEKDAYS.map((_, i) => {
                  const slot = tools.timetable.slots.find(
                    (s) => s.bellPeriodId === period.id && s.weekday === i + 1,
                  );
                  const text = slot
                    ? [
                        slot.subjectName,
                        slot.coverTeacherName
                          ? `Cover: ${slot.coverTeacherName}`
                          : slot.teacherName,
                        slot.roomName,
                        slot.activityLabel,
                      ]
                        .filter(Boolean)
                        .filter((v, idx, a) => a.indexOf(v) === idx)
                        .join(' · ') || '—'
                    : '—';
                  return <span key={`${period.id}-${i}`}>{text}</span>;
                })}
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }
  if (panel === 'attendance') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-pattern">
        <div className="ms-about-card-head">
          <h3 id="portal-pattern">Absence and lateness</h3>
        </div>
        {tools.attendancePattern.total === 0 ? (
          <p className="ms-about-empty">No register marks yet this year.</p>
        ) : (
          <dl className="ms-child-facts">
            <div>
              <dt>Present</dt>
              <dd>{tools.attendancePattern.present}</dd>
            </div>
            <div>
              <dt>Absent</dt>
              <dd>{tools.attendancePattern.absent}</dd>
            </div>
            <div>
              <dt>Late</dt>
              <dd>{tools.attendancePattern.late}</dd>
            </div>
            <div>
              <dt>Sessions</dt>
              <dd>{tools.attendancePattern.total}</dd>
            </div>
          </dl>
        )}
      </section>
    );
  }
  if (panel === 'contact') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-contact">
        <div className="ms-about-card-head">
          <h3 id="portal-contact">Who to contact</h3>
          <a href="/app/messages">Messages</a>
        </div>
        <dl className="ms-child-facts">
          <div>
            <dt>Form teacher</dt>
            <dd>
              {tools.contact.formTeacher
                ? `${tools.contact.formTeacher.displayName} · ${tools.contact.formTeacher.jobTitle}`
                : 'Not assigned'}
            </dd>
          </div>
          <div>
            <dt>School</dt>
            <dd>{tools.contact.school.name}</dd>
          </div>
          <div>
            <dt>Phone</dt>
            <dd>{tools.contact.school.phone || 'Not published'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{tools.contact.school.email || 'Not published'}</dd>
          </div>
        </dl>
      </section>
    );
  }
  if (panel === 'bills') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-wallet">
        <div className="ms-about-card-head">
          <h3 id="portal-wallet">Bill wallet</h3>
        </div>
        <p className="ms-child-note">
          Posted invoices and receipts. Pay with Paystack when the platform adapter is outbox or
          live.
        </p>
        {(tools.bills ?? []).length === 0 ? (
          <p className="ms-about-empty">No issued invoices for this child.</p>
        ) : (
          <ul className="ms-child-stack">
            {(tools.bills ?? []).map((row) => (
              <li key={row.invoice.id}>
                <strong>
                  {row.invoice.invoiceNumber} · {nairaLabel(row.invoice.outstandingKobo)}{' '}
                  outstanding
                </strong>
                <span>
                  Due {row.invoice.dueOn} · {row.invoice.settlement}
                  {row.receipts[0]
                    ? ` · last receipt ${row.receipts[0].receiptNumber} on ${row.receipts[0].paidOn}`
                    : ''}
                </span>
                <PaystackFeePayButton
                  studentId={studentId}
                  invoiceId={row.invoice.id}
                  outstandingKobo={row.invoice.outstandingKobo}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  if (panel === 'calendar') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-cal">
        <div className="ms-about-card-head">
          <h3 id="portal-cal">School calendar</h3>
        </div>
        {tools.calendar.events.length === 0 &&
        tools.calendar.holidays.filter((h) => !h.hidden).length === 0 &&
        tools.calendar.terms.length === 0 ? (
          <p className="ms-about-empty">No published term dates in the current window.</p>
        ) : (
          <ul className="ms-child-stack">
            {tools.calendar.terms.slice(0, 12).map((t) => (
              <li key={t.id}>
                <strong>{t.title}</strong>
                <span>{t.eventDate}</span>
              </li>
            ))}
            {tools.calendar.events.slice(0, 12).map((ev) => (
              <li key={ev.id}>
                <strong>{ev.title}</strong>
                <span>
                  {ev.eventDate} · {ev.category}
                </span>
              </li>
            ))}
            {tools.calendar.holidays
              .filter((h) => !h.hidden)
              .slice(0, 8)
              .map((h) => (
                <li key={h.code}>
                  <strong>{h.title}</strong>
                  <span>{h.startsOn}</span>
                </li>
              ))}
          </ul>
        )}
      </section>
    );
  }
  if (panel === 'documents') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-docs">
        <div className="ms-about-card-head">
          <h3 id="portal-docs">Documents for home</h3>
        </div>
        <p className="ms-child-note">
          Only files the school marked for families, accepted and scan-clean.
        </p>
        {tools.documents.length === 0 ? (
          <p className="ms-about-empty">No home documents are released.</p>
        ) : (
          <ul className="ms-child-stack">
            {tools.documents.map((d) => (
              <li key={d.id}>
                <strong>{d.title}</strong>
                <span>
                  {d.filename} · <a href={`/api/v1/documents/${d.id}/download`}>Download</a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  if (panel === 'results') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-pin">
        <div className="ms-about-card-head">
          <h3 id="portal-pin">Result checker</h3>
        </div>
        <p className="ms-child-note">
          {tools.today?.latestReport
            ? `Latest published report: version ${tools.today.latestReport.versionNo}.`
            : 'No report is published yet.'}{' '}
          The PIN checker uses this child&apos;s admission number. It is not a public checker.
        </p>
        <ResultPinForm studentId={studentId} />
        <ParentPinCheckout
          studentId={studentId}
          academicTermId={tools.calendar.terms[0]?.id ?? null}
        />
      </section>
    );
  }
  if (panel === 'uniform') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-store">
        <div className="ms-about-card-head">
          <h3 id="portal-store">Uniform and book pack</h3>
        </div>
        <p className="ms-child-note">View-only price list. You cannot order or pay from here.</p>
        {!tools.pricePack.enabled ? (
          <p className="ms-about-empty">The school has not published a store price list.</p>
        ) : tools.pricePack.items.length === 0 ? (
          <p className="ms-about-empty">No priced store items are listed.</p>
        ) : (
          ['Uniforms', 'Books', 'Other'].map((pack) => {
            const items = tools.pricePack.items.filter((row) => row.pack === pack);
            if (items.length === 0) return null;
            return (
              <div key={pack} className="ms-child-pack">
                <h4>{pack}</h4>
                <ul className="ms-child-price">
                  {items.map((row, index) => (
                    <li key={`${pack}-${row.name}-${index}`}>
                      <div>
                        <strong>{row.name}</strong>
                        <span>
                          {row.size && row.size !== '—' ? `Size ${row.size}` : 'One size'}
                        </span>
                      </div>
                      <p>{nairaLabel(row.sellingPriceKobo)}</p>
                      <Pill value={row.available ? 'Available' : 'Out of stock'} />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })
        )}
      </section>
    );
  }
  if (panel === 'pickup') {
    return (
      <section className="ms-about-card ms-child-span ms-fam-card" aria-labelledby="portal-pickup">
        <div className="ms-about-card-head">
          <h3 id="portal-pickup">Authorised collectors</h3>
        </div>
        {tools.pickup.length === 0 ? (
          <p className="ms-about-empty">No collectors listed yet.</p>
        ) : (
          <div className="ms-fam-table-wrap">
            <table className="ms-fam-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Relationship</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {tools.pickup.map((p) => (
                  <tr key={p.id}>
                    <td>{p.fullName}</td>
                    <td>{p.relationship}</td>
                    <td>{p.phone || '—'}</td>
                    <td>
                      <Pill value={p.allowed ? 'Allowed' : 'Blocked'} />
                    </td>
                    <td>
                      <RemovePickup studentId={studentId} pickupId={p.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <PickupForm studentId={studentId} />
      </section>
    );
  }
  if (panel === 'leave') {
    const rows = tools.leaveRequests ?? [];
    return (
      <section className="ms-about-card ms-child-span ms-fam-card" aria-labelledby="portal-leave">
        <div className="ms-about-card-head">
          <h3 id="portal-leave">Leave / exeats</h3>
          <LeaveRequestButton studentId={studentId} studentName={studentName} />
        </div>
        {rows.length === 0 ? (
          <p className="ms-about-empty">No leave-out requests on file.</p>
        ) : (
          <div className="ms-fam-table-wrap">
            <table className="ms-fam-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Comments</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.leaveOn}</td>
                    <td>{row.leaveAt}</td>
                    <td>{row.comments || '—'}</td>
                    <td>
                      <Pill value={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  }
  if (panel === 'transport') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-bus">
        <div className="ms-about-card-head">
          <h3 id="portal-bus">Transport</h3>
        </div>
        <p className="ms-child-note">
          Assigned route and today&apos;s bus scans. Live GPS is not used.
        </p>
        {!tools.transport.assigned ? (
          <p className="ms-about-empty">This child is not on a transport route this term.</p>
        ) : (
          <>
            <dl className="ms-child-facts">
              <div>
                <dt>Route</dt>
                <dd>{tools.transport.route?.name}</dd>
              </div>
              <div>
                <dt>Pickup</dt>
                <dd>{tools.transport.route?.pickupTime || '—'}</dd>
              </div>
              <div>
                <dt>Drop-off</dt>
                <dd>{tools.transport.route?.dropoffTime || '—'}</dd>
              </div>
            </dl>
            {tools.transport.todayScans.length === 0 ? (
              <p className="ms-about-empty">No bus scans recorded today.</p>
            ) : (
              <ul className="ms-child-stack">
                {tools.transport.todayScans.map((s, i) => (
                  <li key={`${s.leg}-${i}`}>
                    <strong>{s.leg}</strong>
                    <span>{s.action}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    );
  }
  if (panel === 'library') {
    const requests = tools.libraryRequests ?? [];
    return (
      <section className="ms-about-card ms-child-span ms-fam-card" aria-labelledby="portal-lib">
        <div className="ms-about-card-head">
          <h3 id="portal-lib">Library loans</h3>
          <LoanRequestButton studentId={studentId} />
        </div>
        {requests.length === 0 && tools.library.length === 0 ? (
          <p className="ms-about-empty">No loans or requests on this child.</p>
        ) : (
          <div className="ms-fam-table-wrap">
            <table className="ms-fam-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Detail</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((row) => (
                  <tr key={row.id}>
                    <td>{row.title}</td>
                    <td>{row.comments || 'Request'}</td>
                    <td>
                      <Pill value={row.status} />
                    </td>
                  </tr>
                ))}
                {tools.library.map((l) => (
                  <tr key={l.id}>
                    <td>{l.title}</td>
                    <td>
                      {l.accession} · due {l.dueOn}
                      {l.returnedOn ? ` · returned ${l.returnedOn}` : ''}
                      {l.fineKobo > 0 ? ` · fine ${nairaLabel(l.fineKobo)}` : ''}
                    </td>
                    <td>
                      <Pill value={l.returnedOn ? 'closed' : 'open'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  }
  if (panel === 'homework') {
    return (
      <section className="ms-about-card ms-child-span" aria-labelledby="portal-hw">
        <div className="ms-about-card-head">
          <h3 id="portal-hw">Homework board</h3>
        </div>
        {tools.homework.length === 0 ? (
          <p className="ms-about-empty">No published homework for this class.</p>
        ) : (
          <ul className="ms-child-stack">
            {tools.homework.map((t) => (
              <li key={t.id}>
                <strong>
                  {t.title} {t.missing ? '· missing' : t.submitted ? '· submitted' : ''}
                </strong>
                <span>
                  Due {t.dueOn}
                  {!t.submitted ? (
                    <>
                      {' '}
                      <HomeworkSubmit studentId={studentId} taskId={t.id} />
                    </>
                  ) : null}
                </span>
                {t.body ? <em className="ms-child-note">{t.body}</em> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  return (
    <section className="ms-about-card ms-child-span" aria-labelledby="portal-learn">
      <div className="ms-about-card-head">
        <h3 id="portal-learn">Learning pack</h3>
      </div>
      <p className="ms-child-note">
        Approved teaching outlines only. Answer keys are not included.
      </p>
      {tools.learning.length === 0 ? (
        <p className="ms-about-empty">No approved outlines for this class.</p>
      ) : (
        <ul className="ms-child-stack">
          {tools.learning.map((row) => (
            <li key={row.id}>
              <strong>
                {row.subjectName} · {row.title}
              </strong>
              <span>{row.excerpt || 'No text outline.'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
