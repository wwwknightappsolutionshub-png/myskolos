import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { HomeworkPublishForm, LibraryIssueForm } from '../family-tools-client';
import { StaffProfileForm } from './staff-profile-form';
import { StaffPhotoForm } from './staff-photo-form';
import { aboutMePurpose, showClassroomAboutCards } from './about-me-copy';

export const dynamic = 'force-dynamic';

function initials(given: string, family: string): string {
  return `${given.trim().charAt(0)}${family.trim().charAt(0)}`.toUpperCase() || '?';
}

export default async function StaffAboutPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const res = await serverApiFetch('/api/v1/portal/staff');
  if (!res.ok) {
    let detail = 'About Me is denied until this account has a linked staff directory profile.';
    try {
      const body = (await res.json()) as { message?: string; code?: string };
      if (body.message) detail = body.message;
      else if (body.code) detail = `${detail} (${body.code})`;
    } catch {
      /* keep default */
    }
    return (
      <SchoolModuleShell title="About Me" purpose={aboutMePurpose(me.roles)}>
        <Alert tone="error">{detail}</Alert>
      </SchoolModuleShell>
    );
  }
  const payload = (await res.json()) as {
    staff: {
      staffNumber: string;
      givenName: string;
      familyName: string;
      jobTitle: string | null;
      department: string | null;
      employmentStatus: string;
      startedOn: string | null;
      phoneWhatsapp: string | null;
      addressLine: string | null;
      accountEmail: string | null;
      photoDocumentId: string | null;
    } | null;
    formTeacherAssignments: Array<{
      id: string;
      classGroupId: string;
      className: string;
      academicYearName: string;
      status: string;
    }>;
    teachingAssignments: Array<{
      id: string;
      classGroupId: string;
      className: string;
      subjectName: string;
      academicYearName: string;
      status: string;
    }>;
  };
  const staff = payload.staff;
  const showClassroom = showClassroomAboutCards(me.roles);
  const photoSrc = staff?.photoDocumentId
    ? `/api/v1/documents/${staff.photoDocumentId}/download`
    : null;

  return (
    <SchoolModuleShell
      title="About Me"
      purpose={aboutMePurpose(me.roles)}
      actions={[{ href: '/app/payroll', label: 'Payslip', primary: true }]}
    >
      {!staff ? (
        <Alert>
          This account has no staff directory profile. Ask a school administrator to create one and
          link it here before payslip or About Me tools can load your record.
        </Alert>
      ) : (
        <section className="ms-about-hero" aria-labelledby="about-name">
          <div className="ms-about-photo-wrap">
            <div className="ms-about-photo" aria-hidden={photoSrc ? undefined : true}>
              {photoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoSrc} alt="" />
              ) : (
                <span>{initials(staff.givenName, staff.familyName)}</span>
              )}
            </div>
            <StaffPhotoForm />
          </div>
          <div className="ms-about-identity">
            <p className="ms-about-kicker">{staff.jobTitle || 'Staff'}</p>
            <h2 id="about-name">
              {staff.givenName} {staff.familyName}
            </h2>
            <p className="ms-about-meta">{staff.staffNumber}</p>
            <span className="ms-about-status">{staff.employmentStatus}</span>
          </div>
          <StaffProfileForm
            staff={{
              givenName: staff.givenName,
              familyName: staff.familyName,
              jobTitle: staff.jobTitle,
              department: staff.department,
              startedOn: staff.startedOn,
              phoneWhatsapp: staff.phoneWhatsapp,
              addressLine: staff.addressLine,
              staffNumber: staff.staffNumber,
              employmentStatus: staff.employmentStatus,
              accountEmail: staff.accountEmail || me.email || null,
            }}
          />
        </section>
      )}

      {showClassroom ? (
      <div className="ms-about-grid">
        <section className="ms-about-card" aria-labelledby="about-form">
          <div className="ms-about-card-head">
            <h3 id="about-form">Form-teacher classes</h3>
            <a href="/app/attendance">Mark attendance</a>
          </div>
          {payload.formTeacherAssignments.length === 0 ? (
            <p className="ms-about-empty">No active form-teacher assignment.</p>
          ) : (
            <table className="ms-about-table">
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Year</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {payload.formTeacherAssignments.map((row) => (
                  <tr key={row.id}>
                    <td>{row.className}</td>
                    <td>{row.academicYearName}</td>
                    <td>{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="ms-about-card" aria-labelledby="about-teach">
          <div className="ms-about-card-head">
            <h3 id="about-teach">Teaching assignments</h3>
            <a href="/app/assessments">Open assessments</a>
          </div>
          {payload.teachingAssignments.length === 0 ? (
            <p className="ms-about-empty">No active teaching assignment.</p>
          ) : (
            <table className="ms-about-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Class</th>
                  <th>Year</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {payload.teachingAssignments.map((row) => (
                  <tr key={row.id}>
                    <td>{row.subjectName}</td>
                    <td>{row.className}</td>
                    <td>{row.academicYearName}</td>
                    <td>{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
      ) : null}

      {me.roles.includes('teacher') || me.roles.includes('school_admin') ? (
        <section className="ms-about-card ms-child-span" aria-labelledby="about-hw">
          <div className="ms-about-card-head">
            <h3 id="about-hw">Publish homework</h3>
          </div>
          <p className="ms-child-note">
            Assigned class only. Draft, edit and publish from{' '}
            <a href="/app/homework">Homework</a>. Quick publish still posts immediately for families.
          </p>
          <HomeworkPublishForm
            classes={[
              ...payload.formTeacherAssignments.map((row) => ({
                classGroupId: row.classGroupId,
                className: row.className,
              })),
              ...payload.teachingAssignments.map((row) => ({
                classGroupId: row.classGroupId,
                className: `${row.className} · ${row.subjectName}`,
              })),
            ].filter((row, i, all) => all.findIndex((x) => x.classGroupId === row.classGroupId) === i)}
          />
        </section>
      ) : null}

      {me.roles.includes('librarian') || me.roles.includes('school_admin') ? (
        <section className="ms-about-card ms-child-span" aria-labelledby="about-lib">
          <div className="ms-about-card-head">
            <h3 id="about-lib">Issue library loan</h3>
          </div>
          <p className="ms-child-note">Fines stay staff-adjusted. Families see open loans on the child page.</p>
          <LibraryIssueForm />
        </section>
      ) : null}
    </SchoolModuleShell>
  );
}
