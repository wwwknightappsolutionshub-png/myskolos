import { CtaLink } from '../../../components/marketing/CtaLink';
import { MarketingShell } from '../../../components/marketing/MarketingShell';
import { marketingMetadata } from '../../../components/marketing/page-meta';

export const metadata = marketingMetadata('/modules');

const MODULES: { name: string; summary: string; status: string }[] = [
  {
    name: 'School setup & academics',
    summary:
      'Campuses, class arms, academic years and terms, grades, classes, subjects and class offerings.',
    status: 'Implemented for local pilot evaluation',
  },
  {
    name: 'Admissions & students',
    summary:
      'Applications, decisions, enrolment conversion, student profiles and guardian relationships.',
    status: 'Implemented for local pilot evaluation',
  },
  {
    name: 'Attendance & teaching assignments',
    summary: 'Daily registers scoped to form-teacher assignment or school admin.',
    status: 'Implemented for local pilot evaluation',
  },
  {
    name: 'Assessments & results',
    summary:
      'Assigned assessments, scores and immutable published result snapshots with supersede history.',
    status: 'Implemented for local pilot evaluation',
  },
  {
    name: 'Fees & manual payments',
    summary:
      'Fee schedules, invoices, discounts at issue, staff-recorded payments and refunds in integer kobo. Not bank confirmation.',
    status: 'Implemented for local pilot evaluation',
  },
  {
    name: 'Staff & draft payroll',
    summary: 'Staff directory and draft payroll calculation. Finalise/pay remains policy-gated.',
    status: 'Draft payroll only',
  },
  {
    name: 'Announcements & portals',
    summary:
      'In-app announcements and guardian/student/staff portal views after explicit account provision.',
    status: 'Implemented for local pilot evaluation',
  },
  {
    name: 'Documents, CSV import & reports',
    summary:
      'Private document upload with malware scanning orchestration, student CSV import and essential reports with formula-safe CSV.',
    status: 'Implemented for local pilot evaluation',
  },
];

export default function ModulesPage() {
  return (
    <MarketingShell activePath="/modules">
      <header className="mkt-page-hero">
        <p className="mkt-kicker">Product modules</p>
        <h1 className="mkt-display">What MySkolOS covers</h1>
        <p className="mkt-lede">
          Modules below are described only at the depth already implemented for the first pilot.
          Deferred P1 products (AI, gateway billing commerce, per-school website CMS, CBT and
          others) are not listed as available.
        </p>
      </header>
      <section className="mkt-section" aria-labelledby="module-list-heading">
        <h2 id="module-list-heading" className="ms-sr-only">
          Module list
        </h2>
        <ul className="mkt-module-list">
          {MODULES.map((m) => (
            <li key={m.name}>
              <h3>{m.name}</h3>
              <p>{m.summary}</p>
              <p className="mkt-status">{m.status}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="mkt-section mkt-section-alt">
        <h2>Next step</h2>
        <p>Provision a local school host and walk the workflows with synthetic data.</p>
        <div className="mkt-cta-row">
          <CtaLink href="/onboarding">Begin school setup</CtaLink>
          <CtaLink href="/security" variant="secondary">
            Security overview
          </CtaLink>
        </div>
      </section>
    </MarketingShell>
  );
}
