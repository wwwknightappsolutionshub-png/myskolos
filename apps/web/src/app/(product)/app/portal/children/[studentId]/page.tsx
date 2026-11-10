import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import {
  HomeworkSubmit,
  LeaveForm,
  PickupForm,
  RemovePickup,
  ResultPinForm,
} from '../../family-tools-client';

export const dynamic = 'force-dynamic';

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}₦${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, '0')}`;
}

function initials(given: string, family: string): string {
  return `${given.trim().charAt(0)}${family.trim().charAt(0)}`.toUpperCase() || '?';
}

function isoDay(value: string | null | undefined): string {
  if (!value) return '';
  return value.slice(0, 10);
}

function pillTone(value: string): 'ok' | 'mid' | 'warn' | 'neutral' {
  const s = value.toLowerCase();
  if (['present', 'paid', 'available', 'active'].includes(s)) return 'ok';
  if (['late', 'partial', 'excused'].includes(s)) return 'mid';
  if (['absent', 'unpaid', 'inactive', 'withdrawn', 'out of stock'].includes(s)) return 'warn';
  return 'neutral';
}

function Pill({ value }: { value: string }) {
  return <span className={`ms-child-pill ms-child-pill--${pillTone(value)}`}>{value}</span>;
}

export default async function PortalChildPage({
  params,
}: {
  params: Promise<{ studentId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { studentId } = await params;

  const [
    profileRes,
    attendanceRes,
    resultsRes,
    invoicesRes,
    hostelRes,
    storeRes,
    healthRes,
    noticeRes,
    inboxRes,
    toolsRes,
  ] = await Promise.all([
    serverApiFetch(`/api/v1/portal/children/${studentId}`),
    serverApiFetch(`/api/v1/portal/children/${studentId}/attendance`),
    serverApiFetch(`/api/v1/portal/children/${studentId}/results`),
    serverApiFetch(`/api/v1/portal/children/${studentId}/invoices`),
    serverApiFetch(`/api/v1/hostels/students/${studentId}`),
    serverApiFetch('/api/v1/store/price-list'),
    serverApiFetch(`/api/v1/medics/portal/${studentId}`),
    serverApiFetch('/api/v1/announcements'),
    serverApiFetch('/api/v1/notifications?unreadOnly=1'),
    serverApiFetch(`/api/v1/portal/children/${studentId}/tools`),
  ]);

  if (!profileRes.ok) {
    return (
      <Alert tone="error">
        This student is not linked to the signed-in account, or the record is not in this school.
      </Alert>
    );
  }

  const profile = (await profileRes.json()) as {
    student: {
      admissionNumber: string;
      givenName: string;
      familyName: string;
      preferredName: string | null;
      dateOfBirth: string;
      status: string;
      className: string | null;
      photoDocumentId: string | null;
      hostelThisTerm: string | null;
      transportThisTerm: string | null;
    };
    enrolments: Array<{ status: string; startedOn: string; endedOn: string | null }>;
  };
  const attendance = attendanceRes.ok
    ? ((await attendanceRes.json()) as {
        history: Array<{ date: string; className: string; status: string }>;
      })
    : { history: [] };
  const results = resultsRes.ok
    ? ((await resultsRes.json()) as {
        results: Array<{
          id: string;
          versionNo: number;
          publishedAt: string | null;
          className: string | null;
          subjectName: string | null;
        }>;
      })
    : { results: [] };
  const invoices = invoicesRes.ok
    ? ((await invoicesRes.json()) as {
        invoices: Array<{
          id: string;
          invoiceNumber: string;
          dueOn: string;
          outstandingKobo: number;
          settlement: string;
        }>;
      })
    : { invoices: [] };

  const hostel = hostelRes.ok
    ? ((await hostelRes.json()) as {
        boarders: Array<{ hostelName: string; roomName: string; className: string }>;
        leaveOuts: Array<{ startsOn: string; endsOn: string; status: string; reason: string }>;
      })
    : { boarders: [], leaveOuts: [] };

  const store = storeRes.ok
    ? ((await storeRes.json()) as {
        enabled: boolean;
        items: Array<{ name: string; size: string; sellingPriceKobo: number; available: boolean }>;
      })
    : { enabled: false, items: [] };

  const health = healthRes.ok
    ? ((await healthRes.json()) as {
        profile: {
          bloodGroup: string;
          genotype: string;
          allergies: string;
          conditions: string;
          medications: string;
          doctorName: string;
          hospital: string;
          insurance: string;
          emergencyName: string;
          emergencyPhone: string;
          notesParent: string;
        };
        vaccinations: Array<{ vaccineName: string; givenOn: string }>;
        sickbay: Array<{
          visitedOn: string;
          visitedAt: string | null;
          sentHome: boolean;
          shareWithParent: boolean;
          reason: string | null;
          actionTaken: string | null;
          outcome: string | null;
        }>;
      })
    : null;

  const notices = noticeRes.ok
    ? ((await noticeRes.json()) as {
        announcements: Array<{ id: string; title: string; status: string; publishedAt: string | null }>;
      })
    : { announcements: [] };
  const inbox = inboxRes.ok
    ? ((await inboxRes.json()) as { unread?: number; unreadMessages?: number })
    : { unread: 0, unreadMessages: 0 };

  const invoiceDetails = await Promise.all(
    invoices.invoices.map(async (invoice) => {
      const res = await serverApiFetch(
        `/api/v1/portal/children/${studentId}/invoices/${invoice.id}`,
      );
      if (!res.ok)
        return { invoice, receipts: [] as Array<{ receiptNumber: string; amountKobo: number }> };
      return (await res.json()) as {
        invoice: typeof invoice;
        receipts: Array<{ receiptNumber: string; amountKobo: number }>;
      };
    }),
  );

  const student = profile.student;
  const displayName = `${student.givenName} ${student.familyName}`;
  const photoSrc = student.photoDocumentId
    ? `/api/v1/documents/${student.photoDocumentId}/download`
    : null;
  const today = new Date().toISOString().slice(0, 10);
  const todayMark = attendance.history.find((row) => isoDay(row.date) === today) ?? null;
  const attendancePreview = attendance.history.slice(0, 12);
  const outstandingInvoices = invoiceDetails
    .filter(({ invoice }) => invoice.outstandingKobo > 0)
    .sort((a, b) => isoDay(a.invoice.dueOn).localeCompare(isoDay(b.invoice.dueOn)));
  const nextBill = outstandingInvoices[0] ?? null;
  const latestReport = results.results[0] ?? null;
  const publishedNotices = notices.announcements.filter((row) => row.status === 'published');
  const unreadNotices = inbox.unread ?? 0;
  const currentEnrolment = profile.enrolments.find((row) => !row.endedOn) ?? profile.enrolments[0];
  const tools = toolsRes.ok
    ? ((await toolsRes.json()) as {
        tools: {
          attendancePattern: { present: number; absent: number; late: number; total: number };
          timetable: {
            published: boolean;
            bell: { periods: Array<{ id: string; name: string; startsAt: string; endsAt: string }> } | null;
            slots: Array<{ bellPeriodId: string; weekday: number; activityLabel: string | null }>;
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
          bills?: Array<{
            invoice: { id: string; invoiceNumber: string; dueOn: string; outstandingKobo: number; settlement: string };
            receipts: Array<{ receiptNumber: string; paidOn: string; amountKobo: number }>;
          }>;
        };
      }).tools
    : null;
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return (
    <SchoolModuleShell
      title={displayName}
      purpose="Linked child record on this school host. Every section is still authorised on the server."
      actions={[
        { href: '/app/announcements', label: 'Notices' },
        { href: '/app/portal', label: 'Dashboard', primary: true },
      ]}
      stats={[
        {
          label: 'Class',
          value: student.className || 'Not enrolled',
          textValue: true,
        },
        {
          label: 'Outstanding bills',
          value: String(outstandingInvoices.length),
          note: outstandingInvoices.length === 1 ? 'Issued invoice' : 'Issued invoices',
        },
        {
          label: 'Report cards',
          value: String(results.results.length),
          note: 'Published only',
        },
      ]}
    >
      <section className="ms-child-today" aria-label="Today">
        <header>
          <p>Today</p>
          <h2>{today}</h2>
        </header>
        <ul>
          <li>
            <span>Attendance</span>
            <strong>{todayMark ? todayMark.status : 'Not marked yet'}</strong>
            <em>{todayMark ? todayMark.className : 'From the class register'}</em>
          </li>
          <li>
            <span>Next bill</span>
            <strong>
              {nextBill ? nairaLabel(nextBill.invoice.outstandingKobo) : 'Nothing outstanding'}
            </strong>
            <em>{nextBill ? `Due ${nextBill.invoice.dueOn}` : 'Posted invoices only'}</em>
          </li>
          <li>
            <span>Latest report</span>
            <strong>
              {latestReport
                ? `Version ${latestReport.versionNo}${latestReport.subjectName ? ` · ${latestReport.subjectName}` : ''}`
                : 'None published'}
            </strong>
            <em>
              {latestReport?.publishedAt
                ? isoDay(latestReport.publishedAt)
                : 'Drafts stay hidden'}
            </em>
          </li>
          <li>
            <span>Notices</span>
            <strong>
              {unreadNotices > 0
                ? `${unreadNotices} unread`
                : `${publishedNotices.length} published`}
            </strong>
            <em>
              <a href="/app/announcements">Open notices</a>
              {' · '}
              <a href="/app/messages">Messages</a>
            </em>
          </li>
        </ul>
      </section>

      <section className="ms-about-hero" aria-labelledby="child-name">
        <div className="ms-about-photo" aria-hidden={photoSrc ? undefined : true}>
          {photoSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoSrc} alt="" />
          ) : (
            <span>{initials(student.givenName, student.familyName)}</span>
          )}
        </div>
        <div className="ms-about-identity">
          <p className="ms-about-kicker">{student.className || 'Student'}</p>
          <h2 id="child-name">{displayName}</h2>
          <p className="ms-about-meta">
            {student.admissionNumber}
            {student.preferredName ? ` · ${student.preferredName}` : ''}
          </p>
          <span className="ms-about-status">{student.status}</span>
        </div>
        <dl className="ms-about-facts">
          <div>
            <dt>Date of birth</dt>
            <dd>{student.dateOfBirth}</dd>
          </div>
          <div>
            <dt>Enrolment</dt>
            <dd>
              {currentEnrolment
                ? `${currentEnrolment.status} from ${currentEnrolment.startedOn}`
                : 'No class enrolment is recorded'}
            </dd>
          </div>
          <div>
            <dt>Hostel this term</dt>
            <dd>{student.hostelThisTerm || hostel.boarders[0]?.hostelName || 'Day'}</dd>
          </div>
          <div>
            <dt>Transport this term</dt>
            <dd>{student.transportThisTerm || 'Not recorded'}</dd>
          </div>
        </dl>
      </section>

      <div className="ms-child-grid">
        <section className="ms-about-card" aria-labelledby="portal-att">
          <div className="ms-about-card-head">
            <h3 id="portal-att">Attendance</h3>
            <span>{attendance.history.length} recorded</span>
          </div>
          {attendance.history.length === 0 ? (
            <p className="ms-about-empty">No attendance records are available.</p>
          ) : (
            <table className="ms-about-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Class</th>
                  <th>Mark</th>
                </tr>
              </thead>
              <tbody>
                {attendancePreview.map((row) => (
                  <tr key={`${row.date}-${row.className}`}>
                    <td>{isoDay(row.date)}</td>
                    <td>{row.className}</td>
                    <td>
                      <Pill value={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="ms-about-card" aria-labelledby="portal-res">
          <div className="ms-about-card-head">
            <h3 id="portal-res">Published report cards</h3>
          </div>
          <p className="ms-child-note">
            Unpublished drafts stay hidden. Result PINs, when issued, are on Result Checker.
          </p>
          {results.results.length === 0 ? (
            <p className="ms-about-empty">No published report-card snapshots are available.</p>
          ) : (
            <table className="ms-about-table">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Class</th>
                  <th>Published</th>
                </tr>
              </thead>
              <tbody>
                {results.results.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {row.versionNo}
                      {row.subjectName ? ` · ${row.subjectName}` : ''}
                    </td>
                    <td>{row.className || '—'}</td>
                    <td>{row.publishedAt ? isoDay(row.publishedAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section className="ms-about-card ms-child-span" aria-labelledby="portal-inv">
        <div className="ms-about-card-head">
          <h3 id="portal-inv">Issued invoices</h3>
        </div>
        <p className="ms-child-note">
          Online payments are not available here. Posted receipts appear when they exist.
        </p>
        {invoiceDetails.length === 0 ? (
          <p className="ms-about-empty">No issued invoices are available for this student.</p>
        ) : (
          <ul className="ms-child-bills">
            {invoiceDetails.map(({ invoice, receipts }) => (
              <li key={invoice.id}>
                <div>
                  <strong>{invoice.invoiceNumber}</strong>
                  <p>Due {invoice.dueOn}</p>
                </div>
                <div className="ms-child-bills-amt">
                  <span>{nairaLabel(invoice.outstandingKobo)}</span>
                  <Pill value={invoice.settlement} />
                </div>
                {receipts.length > 0 ? (
                  <ul className="ms-child-receipts">
                    {receipts.map((receipt) => (
                      <li key={receipt.receiptNumber}>
                        Receipt {receipt.receiptNumber} · {nairaLabel(receipt.amountKobo)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="ms-child-grid">
        <section className="ms-about-card" aria-labelledby="portal-hostel">
          <div className="ms-about-card-head">
            <h3 id="portal-hostel">Hostel</h3>
          </div>
          {hostel.boarders.length === 0 ? (
            <p className="ms-about-empty">No hostel assignment is recorded for this student.</p>
          ) : (
            <ul className="ms-child-stack">
              {hostel.boarders.map((row, index) => (
                <li key={`${row.hostelName}-${index}`}>
                  <strong>{row.hostelName}</strong>
                  <span>
                    Room {row.roomName}
                    {row.className ? ` · ${row.className}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {hostel.leaveOuts.length > 0 ? (
            <ul className="ms-child-stack ms-child-stack--tight">
              {hostel.leaveOuts.map((row, index) => (
                <li key={`${row.startsOn}-${index}`}>
                  <strong>
                    Leave-out {row.startsOn}–{row.endsOn}
                  </strong>
                  <span>
                    {row.status}
                    {row.reason ? ` · ${row.reason}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="ms-about-card" aria-labelledby="portal-health">
          <div className="ms-about-card-head">
            <h3 id="portal-health">Health</h3>
          </div>
          {!health ? (
            <p className="ms-about-empty">No health record is available for this child.</p>
          ) : (
            <>
              <dl className="ms-child-facts">
                <div>
                  <dt>Blood group</dt>
                  <dd>{health.profile.bloodGroup || '—'}</dd>
                </div>
                <div>
                  <dt>Genotype</dt>
                  <dd>{health.profile.genotype || '—'}</dd>
                </div>
                <div>
                  <dt>Allergies</dt>
                  <dd>{health.profile.allergies || '—'}</dd>
                </div>
                <div>
                  <dt>Conditions</dt>
                  <dd>{health.profile.conditions || '—'}</dd>
                </div>
                <div>
                  <dt>Medications</dt>
                  <dd>{health.profile.medications || '—'}</dd>
                </div>
                <div>
                  <dt>Doctor</dt>
                  <dd>{health.profile.doctorName || '—'}</dd>
                </div>
                <div>
                  <dt>Hospital</dt>
                  <dd>{health.profile.hospital || '—'}</dd>
                </div>
                <div>
                  <dt>Insurance</dt>
                  <dd>{health.profile.insurance || '—'}</dd>
                </div>
                <div className="ms-child-facts-wide">
                  <dt>Emergency</dt>
                  <dd>
                    {[health.profile.emergencyName, health.profile.emergencyPhone]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </dd>
                </div>
              </dl>
              {health.profile.notesParent ? (
                <p className="ms-child-note">{health.profile.notesParent}</p>
              ) : null}
              {health.vaccinations.length > 0 ? (
                <ul className="ms-child-stack ms-child-stack--tight">
                  {health.vaccinations.map((row, index) => (
                    <li key={`${row.vaccineName}-${index}`}>
                      <strong>{row.vaccineName}</strong>
                      <span>{row.givenOn}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {health.sickbay.length > 0 ? (
                <ul className="ms-child-stack ms-child-stack--tight">
                  {health.sickbay.map((row, index) => (
                    <li key={`${row.visitedOn}-${index}`}>
                      <strong>
                        Sickbay {row.visitedOn}
                        {row.visitedAt ? ` · ${row.visitedAt}` : ''}
                      </strong>
                      <span>
                        {row.sentHome ? 'Sent home' : 'Kept in school'}
                        {row.reason ? ` · ${row.reason}` : ''}
                        {row.actionTaken
                          ? ` · ${row.actionTaken}`
                          : row.outcome
                            ? ` · ${row.outcome}`
                            : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </section>
      </div>

      <section className="ms-about-card ms-child-span" aria-labelledby="portal-store">
        <div className="ms-about-card-head">
          <h3 id="portal-store">Uniform and book pack</h3>
        </div>
        <p className="ms-child-note">View-only price list. You cannot order or pay from here.</p>
        {!(tools?.pricePack.enabled ?? store.enabled) ? (
          <p className="ms-about-empty">The school has not published a store price list.</p>
        ) : (tools?.pricePack.items.length ?? store.items.length) === 0 ? (
          <p className="ms-about-empty">No priced store items are listed.</p>
        ) : (
          ['Uniforms', 'Books', 'Other'].map((pack) => {
            const items = (tools?.pricePack.items ?? store.items.map((row) => ({ ...row, pack: 'Other' }))).filter(
              (row) => row.pack === pack,
            );
            if (items.length === 0) return null;
            return (
              <div key={pack} className="ms-child-pack">
                <h4>{pack}</h4>
                <ul className="ms-child-price">
                  {items.map((row, index) => (
                    <li key={`${pack}-${row.name}-${index}`}>
                      <div>
                        <strong>{row.name}</strong>
                        <span>{row.size && row.size !== '—' ? `Size ${row.size}` : 'One size'}</span>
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

      {!tools ? (
        <Alert>Family tools could not load for this session. Child identity above is still authorised.</Alert>
      ) : (
        <>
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
                  {weekdays.map((d) => (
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
                    {weekdays.map((_, i) => {
                      const slot = tools.timetable.slots.find(
                        (s) => s.bellPeriodId === period.id && s.weekday === i + 1,
                      );
                      return <span key={`${period.id}-${i}`}>{slot?.activityLabel || '—'}</span>;
                    })}
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="ms-about-grid">
            <section className="ms-about-card" aria-labelledby="portal-pattern">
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
            <section className="ms-about-card" aria-labelledby="portal-contact">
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
          </div>

          <section className="ms-about-card ms-child-span" aria-labelledby="portal-wallet">
            <div className="ms-about-card-head">
              <h3 id="portal-wallet">Bill wallet</h3>
            </div>
            <p className="ms-child-note">Posted invoices and receipts only. There is no online payment here.</p>
            {(tools.bills ?? []).length === 0 ? (
              <p className="ms-about-empty">No issued invoices for this child.</p>
            ) : (
              <ul className="ms-child-stack">
                {(tools.bills ?? []).map((row) => (
                  <li key={row.invoice.id}>
                    <strong>
                      {row.invoice.invoiceNumber} · {nairaLabel(row.invoice.outstandingKobo)} outstanding
                    </strong>
                    <span>
                      Due {row.invoice.dueOn} · {row.invoice.settlement}
                      {row.receipts[0]
                        ? ` · last receipt ${row.receipts[0].receiptNumber} on ${row.receipts[0].paidOn}`
                        : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="ms-about-grid">
            <section className="ms-about-card" aria-labelledby="portal-cal">
              <div className="ms-about-card-head">
                <h3 id="portal-cal">School calendar</h3>
              </div>
              {tools.calendar.events.length === 0 &&
              tools.calendar.holidays.filter((h) => !h.hidden).length === 0 &&
              tools.calendar.terms.length === 0 ? (
                <p className="ms-about-empty">No published term dates in the current window.</p>
              ) : (
                <ul className="ms-child-stack">
                  {tools.calendar.terms.slice(0, 8).map((t) => (
                    <li key={t.id}>
                      <strong>{t.title}</strong>
                      <span>{t.eventDate}</span>
                    </li>
                  ))}
                  {tools.calendar.events.slice(0, 8).map((ev) => (
                    <li key={ev.id}>
                      <strong>{ev.title}</strong>
                      <span>
                        {ev.eventDate} · {ev.category}
                      </span>
                    </li>
                  ))}
                  {tools.calendar.holidays
                    .filter((h) => !h.hidden)
                    .slice(0, 6)
                    .map((h) => (
                      <li key={h.code}>
                        <strong>{h.title}</strong>
                        <span>{h.startsOn}</span>
                      </li>
                    ))}
                </ul>
              )}
            </section>
            <section className="ms-about-card" aria-labelledby="portal-docs">
              <div className="ms-about-card-head">
                <h3 id="portal-docs">Documents for home</h3>
              </div>
              <p className="ms-child-note">Only files the school marked for families, accepted and scan-clean.</p>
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
          </div>

          <section className="ms-about-card ms-child-span" aria-labelledby="portal-pin">
            <div className="ms-about-card-head">
              <h3 id="portal-pin">Result checker</h3>
            </div>
            <p className="ms-child-note">
              Uses this child&apos;s admission number plus a school-issued PIN. It is not a public checker.
            </p>
            <ResultPinForm studentId={studentId} />
          </section>

          <div className="ms-about-grid">
            <section className="ms-about-card" aria-labelledby="portal-pickup">
              <div className="ms-about-card-head">
                <h3 id="portal-pickup">Authorised collectors</h3>
              </div>
              {tools.pickup.length === 0 ? (
                <p className="ms-about-empty">No collectors listed yet.</p>
              ) : (
                <ul className="ms-child-stack">
                  {tools.pickup.map((p) => (
                    <li key={p.id}>
                      <strong>
                        {p.fullName} · {p.relationship}
                      </strong>
                      <span>
                        {p.phone || 'No phone'} · {p.allowed ? 'Allowed' : 'Blocked'}{' '}
                        <RemovePickup studentId={studentId} pickupId={p.id} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <PickupForm studentId={studentId} />
            </section>
            <section className="ms-about-card" aria-labelledby="portal-leave">
              <div className="ms-about-card-head">
                <h3 id="portal-leave">Leave / exeats</h3>
              </div>
              {(tools.hostel?.leaveOuts ?? []).length === 0 ? (
                <p className="ms-about-empty">No leave-out requests on file.</p>
              ) : (
                <ul className="ms-child-stack">
                  {(tools.hostel?.leaveOuts ?? []).map((row) => (
                    <li key={row.id}>
                      <strong>
                        {row.startsOn} → {row.endsOn}
                      </strong>
                      <span>
                        {row.status} · {row.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <LeaveForm studentId={studentId} canRequest={Boolean(tools.isBoarder)} />
            </section>
          </div>

          <div className="ms-about-grid">
            <section className="ms-about-card" aria-labelledby="portal-bus">
              <div className="ms-about-card-head">
                <h3 id="portal-bus">Transport</h3>
              </div>
              <p className="ms-child-note">Assigned route and today&apos;s bus scans. Live GPS is not used.</p>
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
            <section className="ms-about-card" aria-labelledby="portal-lib">
              <div className="ms-about-card-head">
                <h3 id="portal-lib">Library loans</h3>
              </div>
              {tools.library.length === 0 ? (
                <p className="ms-about-empty">No loans on this child.</p>
              ) : (
                <ul className="ms-child-stack">
                  {tools.library.map((l) => (
                    <li key={l.id}>
                      <strong>{l.title}</strong>
                      <span>
                        {l.accession} · due {l.dueOn}
                        {l.returnedOn ? ` · returned ${l.returnedOn}` : ' · on loan'}
                        {l.fineKobo > 0 ? ` · fine ${nairaLabel(l.fineKobo)}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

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

          <section className="ms-about-card ms-child-span" aria-labelledby="portal-learn">
            <div className="ms-about-card-head">
              <h3 id="portal-learn">Learning pack</h3>
            </div>
            <p className="ms-child-note">Approved teaching outlines only. Answer keys are not included.</p>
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
        </>
      )}
    </SchoolModuleShell>
  );
}
