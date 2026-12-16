import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { LiveCrudListPanel, RestrictedActionNote } from '../cc-live-panels';
import { PaystackBillingPanel } from './paystack-billing-panel';
import { PublicPriceEditor } from './public-prices';

export const dynamic = 'force-dynamic';

export default function PlatformBillingPage() {
  const group = getPlatformMenuGroup('billing')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Billing"
      purpose="MySkolOS subscription administration for schools as customers — not parent fee collection."
      actions={[
        { href: '/platform/billing/mrr', label: 'Revenue & MRR' },
        { href: '/platform/schools', label: 'Schools' },
        { href: '/platform/reports', label: 'Reports', primary: true },
      ]}
    >
      <p className="ms-desk-note">
        <code>paid_manual</code> remains bookkeeping. Wave 9 Paystack can mark{' '}
        <code>paid_paystack</code> on this control-plane ledger only — never on a school fee invoice.
      </p>
      <PublicPriceEditor />
      <LiveCrudListPanel
        title="Plan catalogue"
        hint="platform_plans"
        loadPath="/plans"
        listKey="plans"
        columns={[
          { key: 'code', label: 'Code' },
          { key: 'name', label: 'Name' },
          { key: 'monthlyPriceMinor', label: 'Monthly (minor)' },
          { key: 'annualPriceMinor', label: 'Annual (minor)' },
          { key: 'currency', label: 'Currency' },
          { key: 'publicationStatus', label: 'Publication' },
          { key: 'active', label: 'Active' },
          { key: 'smsEnabled', label: 'SMS' },
          { key: 'whatsappEnabled', label: 'WhatsApp' },
        ]}
        createPath="/plans"
        createExpectedStatus={201}
        createFields={[
          { name: 'code', label: 'Code', placeholder: 'growth' },
          { name: 'name', label: 'Name' },
          { name: 'description', label: 'Description' },
          { name: 'monthlyPriceMinor', label: 'Monthly price in minor units' },
          { name: 'annualPriceMinor', label: 'Annual price in minor units' },
          { name: 'publicationStatus', label: 'draft, published, or archived' },
          { name: 'moduleCodes', label: 'Module codes, comma separated' },
          { name: 'taxLabel', label: 'Tax label' },
          { name: 'taxNote', label: 'Tax note' },
          { name: 'smsEnabled', label: 'smsEnabled (true/false)' },
          { name: 'whatsappEnabled', label: 'whatsappEnabled (true/false)' },
        ]}
      />
      <LiveCrudListPanel
        title="Public notices"
        hint="Draft text is not shown on the public site"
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
        createFields={[
          { name: 'kind', label: 'privacy or data_processing' },
          { name: 'title', label: 'Title' },
          { name: 'body', label: 'Notice text' },
          { name: 'status', label: 'draft or published' },
          { name: 'effectiveOn', label: 'Effective date YYYY-MM-DD' },
        ]}
      />
      <LiveCrudListPanel
        title="Testimonials"
        hint="Leave this empty unless the quote and the person are real"
        loadPath="/testimonials"
        listKey="testimonials"
        columns={[
          { key: 'attribution', label: 'Person' },
          { key: 'status', label: 'Status' },
          { key: 'sortOrder', label: 'Order' },
        ]}
        createPath="/testimonials"
        createExpectedStatus={201}
        createFields={[
          { name: 'quote', label: 'Quote' },
          { name: 'attribution', label: 'Person' },
          { name: 'roleLabel', label: 'Role' },
          { name: 'sortOrder', label: 'Order' },
          { name: 'status', label: 'draft or published' },
          { name: 'altText', label: 'Image description' },
        ]}
      />
      <LiveCrudListPanel
        title="Brand files"
        hint="A published file must be a path on this site, such as /pwa/mark.svg"
        loadPath="/brand-assets"
        listKey="brand"
        columns={[
          { key: 'slot', label: 'Slot' },
          { key: 'status', label: 'Status' },
          { key: 'mediaPath', label: 'Path' },
        ]}
        createPath="/brand-assets"
        createExpectedStatus={200}
        createFields={[
          { name: 'slot', label: 'primary_logo, logo_on_dark, logo_on_light, or imagery' },
          { name: 'mediaPath', label: 'Site path' },
          { name: 'altText', label: 'Alt text' },
          { name: 'status', label: 'draft or published' },
        ]}
      />
      <LiveCrudListPanel
        title="Tenant entitlements"
        hint="One active entitlement per tenant"
        loadPath="/entitlements"
        listKey="entitlements"
        columns={[
          { key: 'tenantSlug', label: 'School' },
          { key: 'planCode', label: 'Plan' },
          { key: 'status', label: 'Status' },
          { key: 'seatsLimit', label: 'Seats' },
          { key: 'aiEnabled', label: 'AI' },
          { key: 'announcementEmailDailyCap', label: 'Ann. email cap' },
          { key: 'startsAt', label: 'Starts' },
        ]}
        createPath="/entitlements"
        createExpectedStatus={201}
        createFields={[
          { name: 'tenantId', label: 'Tenant UUID' },
          { name: 'planId', label: 'Plan UUID' },
          { name: 'seatsLimit', label: 'Student seats (e.g. 100)' },
          { name: 'aiEnabled', label: 'aiEnabled (true/false)' },
          { name: 'aiMonthlyTokenAllowance', label: 'AI monthly tokens', placeholder: '2000000' },
          { name: 'announcementEmailDailyCap', label: 'Announcement emails per day', placeholder: '200' },
          { name: 'notes', label: 'Notes' },
        ]}
      />
      <LiveCrudListPanel
        title="Subscription records"
        hint="Draft / issued / paid_manual / paid_paystack — SaaS only"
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
        createFields={[
          { name: 'tenantId', label: 'Tenant UUID' },
          { name: 'periodLabel', label: 'Period', placeholder: '2026-Q4' },
          { name: 'amountMinor', label: 'Amount (minor units)', placeholder: '0' },
        ]}
      />
      <PaystackBillingPanel />
      <RestrictedActionNote
        code="PAYSTACK_LIVE_KEYS"
        message="Live Paystack still requires an env: or file: secret_ref. Lab outbox is not production card-charge evidence."
      />
    </PlatformModuleShell>
  );
}
