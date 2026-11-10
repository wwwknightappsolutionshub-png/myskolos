import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { FAMILY_TOOL_PAGES } from '@/lib/family-tools';

export const dynamic = 'force-dynamic';

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}₦${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, '0')}`;
}

function initials(given: string, family: string): string {
  return `${given.trim().charAt(0)}${family.trim().charAt(0)}`.toUpperCase() || '?';
}

export default async function PortalHomePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const [homeRes, meRes] = await Promise.all([
    serverApiFetch('/api/v1/portal/family-home'),
    serverApiFetch('/api/v1/portal/me'),
  ]);
  if (!meRes.ok) {
    return <Alert tone="error">Unable to load portal context for this school session.</Alert>;
  }
  const payload = (await meRes.json()) as {
    context: {
      roles: string[];
      guardian: { id: string; givenName: string; familyName: string } | null;
      student: { id: string; admissionNumber: string; givenName: string; familyName: string } | null;
      children: Array<{
        id: string;
        admissionNumber: string;
        givenName: string;
        familyName: string;
        relationship: string;
      }>;
      staff: { givenName: string; familyName: string; staffNumber: string } | null;
    };
  };
  const ctx = payload.context;
  const home = homeRes.ok
    ? ((await homeRes.json()) as {
        unread: number;
        unreadMessages: number;
        notices: Array<{ id: string; title: string; publishedAt: string | null }>;
        office: { schoolName: string; phone: string | null; email: string | null };
        children: Array<{
          id: string;
          admissionNumber: string;
          givenName: string;
          familyName: string;
          relationship: string;
          className: string | null;
          todayAttendance: string | null;
          nextBillKobo: number;
          nextBillDueOn: string | null;
          latestReport: { versionNo: number; publishedAt: string | null } | null;
        }>;
      })
    : null;

  const family = Boolean(ctx.guardian || ctx.student);
  const primaryChild = home?.children[0] ?? null;

  return (
    <SchoolModuleShell
      title="Dashboard"
      purpose="Family dashboard on this school host. A guardian relationship does not grant a session until a school administrator links an account. There is no public self-registration."
      actions={
        ctx.staff || me.roles.includes('teacher')
          ? [{ href: '/app/portal/staff', label: 'About Me', primary: true }]
          : [{ href: '/app/account', label: 'My account', primary: true }]
      }
      destinations={[
        { href: '/app/messages', label: 'Messages', detail: 'School inbox' },
        { href: '/app/announcements', label: 'Notices', detail: 'Published only' },
        { href: '/app/account', label: 'My account', detail: 'Security & MFA' },
      ]}
    >
      {family && home ? (
        <section className="ms-family-desk" aria-labelledby="family-today">
          <header className="ms-family-desk-head">
            <p>Today</p>
            <h2 id="family-today">Family board on this school host</h2>
            <span>
              {home.children.length} linked {home.children.length === 1 ? 'child' : 'children'} ·
              tools open on the child record
            </span>
          </header>

          {home.children.length === 0 ? (
            <p className="ms-about-empty">No students are linked to this account.</p>
          ) : (
            <div className="ms-family-desk-body">
              <ul className="ms-family-kids">
                {home.children.map((child) => (
                  <li key={child.id}>
                    <a className="ms-family-kid" href={`/app/portal/children/${child.id}`}>
                      <span className="ms-family-kid-mark" aria-hidden>
                        {initials(child.givenName, child.familyName)}
                      </span>
                      <span className="ms-family-kid-id">
                        <strong>
                          {child.givenName} {child.familyName}
                        </strong>
                        <em>
                          {child.admissionNumber}
                          {child.className ? ` · ${child.className}` : ''}
                          {child.relationship ? ` · ${child.relationship}` : ''}
                        </em>
                      </span>
                      <span className="ms-family-kid-cta">Open record</span>
                    </a>
                    <dl className="ms-family-kid-metrics">
                      <div>
                        <dt>Attendance</dt>
                        <dd>{child.todayAttendance ?? 'Not marked'}</dd>
                      </div>
                      <div>
                        <dt>Next bill</dt>
                        <dd>
                          {child.nextBillKobo > 0
                            ? `${nairaLabel(child.nextBillKobo)}${child.nextBillDueOn ? ` due ${child.nextBillDueOn}` : ''}`
                            : 'None outstanding'}
                        </dd>
                      </div>
                      <div>
                        <dt>Report</dt>
                        <dd>
                          {child.latestReport
                            ? `Version ${child.latestReport.versionNo}`
                            : 'None published'}
                        </dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>

              <aside className="ms-family-pulse" aria-label="School notices and contact">
                <div>
                  <h3>Inbox</h3>
                  <p>
                    {home.unread} unread notification{home.unread === 1 ? '' : 's'}
                    {home.unreadMessages > 0 ? ` · ${home.unreadMessages} messages` : ''}
                  </p>
                  <p>
                    <a href="/app/messages">Open Messages</a>
                    {' · '}
                    <a href="/app/announcements">Notices</a>
                  </p>
                </div>
                {home.notices.length === 0 ? (
                  <p className="ms-about-empty">No published notices for this account.</p>
                ) : (
                  <ul>
                    {home.notices.slice(0, 4).map((n) => (
                      <li key={n.id}>
                        <strong>{n.title}</strong>
                        <span>{n.publishedAt ? n.publishedAt.slice(0, 10) : 'Published'}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <dl>
                  <div>
                    <dt>School</dt>
                    <dd>{home.office.schoolName}</dd>
                  </div>
                  <div>
                    <dt>Phone</dt>
                    <dd>{home.office.phone || 'Not published'}</dd>
                  </div>
                  <div>
                    <dt>Email</dt>
                    <dd>{home.office.email || 'Not published'}</dd>
                  </div>
                </dl>
                <p className="ms-child-note">Form-teacher names are on each child page.</p>
              </aside>
            </div>
          )}

          {primaryChild ? (
            <nav className="ms-family-tools" aria-label="Family tools">
              <p>Family menu for {primaryChild.givenName}</p>
              <ul>
                {FAMILY_TOOL_PAGES.map((tool) => (
                  <li key={tool.slug}>
                    <a href={`/app/family/${tool.slug}?studentId=${primaryChild.id}`}>
                      <strong>{tool.label}</strong>
                      <span>{tool.detail}</span>
                    </a>
                  </li>
                ))}
              </ul>
              {home.children.length > 1 ? (
                <p className="ms-child-note">
                  Other linked children have the same tools on their own record.
                </p>
              ) : null}
            </nav>
          ) : null}
        </section>
      ) : ctx.guardian ? (
        <p className="ms-ov-quiet">Linked children could not be loaded for this session.</p>
      ) : null}

      {ctx.student && !ctx.guardian ? (
        <p className="ms-child-note">
          <a href={`/app/portal/children/${ctx.student.id}`}>Open my permitted records</a>
        </p>
      ) : null}

      {!ctx.guardian && !ctx.student && !ctx.staff && !me.roles.includes('teacher') ? (
        <Alert>
          This account has no portal record link. Ask a school administrator to provision access
          from the student record. Matching an email address is not enough.
        </Alert>
      ) : null}
    </SchoolModuleShell>
  );
}
