'use client';

import Link from 'next/link';
import { PlatformDeskCallout, PlatformDeskCategory } from '../platform-desk';
import { LiveCrudListPanel, RestrictedActionNote } from '../cc-live-panels';
import { PaystackBillingPanel } from './paystack-billing-panel';
import { PublicPriceEditor } from './public-prices';

const BILLING_SECTIONS = [
  { id: 'billing-pricing', label: 'Pricing & plans' },
  { id: 'billing-marketing', label: 'Public site' },
  { id: 'billing-subscriptions', label: 'School subscriptions' },
  { id: 'billing-paystack', label: 'Paystack' },
] as const;

export function BillingWorkspace() {
  return (
    <div className="ms-billing-workspace ms-plat-panel-stack">
      <PlatformDeskCallout>
        MySkolOS subscription ledger only — not parent school fees. <code>paid_manual</code> is
        bookkeeping; <code>paid_paystack</code> applies here when live keys and{' '}
        <code>secret_ref</code> are configured.
      </PlatformDeskCallout>

      <nav className="ms-plat-billing-nav" aria-label="Billing sections">
        {BILLING_SECTIONS.map((item) => (
          <a key={item.id} href={`#${item.id}`}>
            {item.label}
          </a>
        ))}
        <Link href="/platform/billing/mrr" className="ms-plat-billing-nav-cta">
          Revenue &amp; MRR
        </Link>
      </nav>

      <PlatformDeskCategory
        id="billing-pricing"
        className="ms-plat-billing-category"
        title="Pricing & plan catalogue"
        description="Marketing prices and internal plan rows used for entitlements."
      >
        <div className="ms-plat-billing-group">
          <PublicPriceEditor />
          <LiveCrudListPanel
            sectionClassName="ms-plat-section--nested"
            title="Plan catalogue"
            hint="platform_plans — publication status and module bundles"
            loadPath="/plans"
            listKey="plans"
            columns={[
              { key: 'code', label: 'Code' },
              { key: 'name', label: 'Name' },
              { key: 'monthlyPriceMinor', label: 'Monthly' },
              { key: 'annualPriceMinor', label: 'Annual' },
              { key: 'currency', label: 'CCY' },
              { key: 'publicationStatus', label: 'Publication' },
              { key: 'active', label: 'Active' },
              { key: 'smsEnabled', label: 'SMS' },
              { key: 'whatsappEnabled', label: 'WhatsApp' },
            ]}
            createPath="/plans"
            createExpectedStatus={201}
            createDisclosureSummary="Add plan"
            createLead="Creates a catalogue row. Publish from the table workflow when copy and amounts are verified."
            createSubmitLabel="Create plan"
            createFields={[
              { name: 'code', label: 'Code', placeholder: 'growth' },
              { name: 'name', label: 'Name' },
              { name: 'description', label: 'Description' },
              { name: 'monthlyPriceMinor', label: 'Monthly price (minor units)' },
              { name: 'annualPriceMinor', label: 'Annual price (minor units)' },
              { name: 'publicationStatus', label: 'draft, published, or archived' },
              { name: 'moduleCodes', label: 'Module codes (comma separated)' },
              { name: 'taxLabel', label: 'Tax label' },
              { name: 'taxNote', label: 'Tax note' },
              { name: 'smsEnabled', label: 'smsEnabled (true/false)' },
              { name: 'whatsappEnabled', label: 'whatsappEnabled (true/false)' },
            ]}
          />
        </div>
      </PlatformDeskCategory>

      <PlatformDeskCategory
        id="billing-marketing"
        className="ms-plat-billing-category"
        title="Public site content"
        description="Legal notices, testimonials, and brand paths — draft rows stay off the public site."
      >
        <div className="ms-plat-billing-group">
          <LiveCrudListPanel
            sectionClassName="ms-plat-section--nested"
            title="Public notices"
            hint="Privacy and data-processing pages"
            loadPath="/public-documents"
            listKey="documents"
            columns={[
              { key: 'kind', label: 'Kind' },
              { key: 'title', label: 'Title' },
              { key: 'status', label: 'Status' },
              { key: 'revision', label: 'Revision' },
              { key: 'effectiveOn', label: 'Effective' },
            ]}
            createPath="/public-documents"
            createExpectedStatus={200}
            createDisclosureSummary="Add notice"
            createSubmitLabel="Save notice"
            createFields={[
              { name: 'kind', label: 'Kind', placeholder: 'privacy or data_processing' },
              { name: 'title', label: 'Title' },
              { name: 'body', label: 'Notice text' },
              { name: 'status', label: 'draft or published' },
              { name: 'effectiveOn', label: 'Effective date (YYYY-MM-DD)' },
            ]}
          />
          <LiveCrudListPanel
            sectionClassName="ms-plat-section--nested"
            title="Testimonials"
            hint="Publish only verified quotes"
            loadPath="/testimonials"
            listKey="testimonials"
            columns={[
              { key: 'attribution', label: 'Person' },
              { key: 'status', label: 'Status' },
              { key: 'sortOrder', label: 'Order' },
            ]}
            createPath="/testimonials"
            createExpectedStatus={201}
            createDisclosureSummary="Add testimonial"
            createSubmitLabel="Create testimonial"
            createFields={[
              { name: 'quote', label: 'Quote' },
              { name: 'attribution', label: 'Person' },
              { name: 'roleLabel', label: 'Role' },
              { name: 'sortOrder', label: 'Sort order' },
              { name: 'status', label: 'draft or published' },
              { name: 'altText', label: 'Image description' },
            ]}
          />
          <LiveCrudListPanel
            sectionClassName="ms-plat-section--nested"
            title="Brand files"
            hint="Paths on this site, e.g. /pwa/mark.svg"
            loadPath="/brand-assets"
            listKey="brand"
            columns={[
              { key: 'slot', label: 'Slot' },
              { key: 'status', label: 'Status' },
              { key: 'mediaPath', label: 'Path' },
            ]}
            createPath="/brand-assets"
            createExpectedStatus={200}
            createDisclosureSummary="Add brand file"
            createSubmitLabel="Save asset"
            createFields={[
              {
                name: 'slot',
                label: 'Slot',
                placeholder: 'primary_logo, logo_on_dark, logo_on_light, or imagery',
              },
              { name: 'mediaPath', label: 'Site path' },
              { name: 'altText', label: 'Alt text' },
              { name: 'status', label: 'draft or published' },
            ]}
          />
        </div>
      </PlatformDeskCategory>

      <PlatformDeskCategory
        id="billing-subscriptions"
        className="ms-plat-billing-category"
        title="School subscriptions"
        description="Assign plans to tenants and track SaaS invoice periods."
      >
        <div className="ms-plat-billing-group">
          <LiveCrudListPanel
            sectionClassName="ms-plat-section--nested"
            title="Tenant entitlements"
            hint="One active entitlement per school tenant"
            loadPath="/entitlements"
            listKey="entitlements"
            columns={[
              { key: 'tenantSlug', label: 'School' },
              { key: 'planCode', label: 'Plan' },
              { key: 'status', label: 'Status' },
              { key: 'seatsLimit', label: 'Seats' },
              { key: 'aiEnabled', label: 'AI' },
              { key: 'announcementEmailDailyCap', label: 'Email cap' },
              { key: 'startsAt', label: 'Starts' },
            ]}
            createPath="/entitlements"
            createExpectedStatus={201}
            createDisclosureSummary="Assign entitlement"
            createSubmitLabel="Create entitlement"
            createFields={[
              { name: 'tenantId', label: 'School tenant UUID' },
              { name: 'planId', label: 'Plan UUID' },
              { name: 'seatsLimit', label: 'Student seats', placeholder: '100' },
              { name: 'aiEnabled', label: 'aiEnabled (true/false)' },
              { name: 'aiMonthlyTokenAllowance', label: 'AI monthly tokens', placeholder: '2000000' },
              {
                name: 'announcementEmailDailyCap',
                label: 'Announcement emails per day',
                placeholder: '200',
              },
              { name: 'notes', label: 'Notes' },
            ]}
          />
          <LiveCrudListPanel
            sectionClassName="ms-plat-section--nested"
            title="Subscription records"
            hint="Statuses: draft, issued, paid_manual, paid_paystack"
            loadPath="/subscriptions"
            listKey="subscriptions"
            columns={[
              { key: 'tenantSlug', label: 'School' },
              { key: 'periodLabel', label: 'Period' },
              { key: 'amountMinor', label: 'Amount' },
              { key: 'status', label: 'Status' },
            ]}
            createPath="/subscriptions"
            createExpectedStatus={201}
            createDisclosureSummary="Add subscription period"
            createSubmitLabel="Create record"
            createFields={[
              { name: 'tenantId', label: 'School tenant UUID' },
              { name: 'periodLabel', label: 'Period', placeholder: '2026-Q4' },
              { name: 'amountMinor', label: 'Amount (minor units)', placeholder: '0' },
            ]}
          />
        </div>
      </PlatformDeskCategory>

      <PlatformDeskCategory
        id="billing-paystack"
        className="ms-plat-billing-category"
        title="Paystack & checkout"
        description="Control-plane adapter — never used for in-school fee invoices."
      >
        <div className="ms-plat-billing-group">
          <PaystackBillingPanel />
          <RestrictedActionNote
            code="PAYSTACK_LIVE_KEYS"
            message="Live Paystack still requires an env: or file: secret_ref. Lab outbox is not production card-charge evidence."
          />
        </div>
      </PlatformDeskCategory>
    </div>
  );
}