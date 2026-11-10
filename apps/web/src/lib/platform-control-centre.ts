/**
 * Canonical Platform Owner Control Centre menu catalog.
 * Connection statuses are honest — NOT CONNECTED ≠ empty success.
 * Keep in sync with docs/47 §8 when statuses change.
 */
import type { NavIconName } from '@myskolos/ui';

export type ConnectionStatus =
  | 'CONNECTED'
  | 'PARTIALLY_CONNECTED'
  | 'NOT_CONNECTED'
  | 'RESTRICTED'
  | 'DEFERRED';

export type PlatformToolDef = {
  id: string;
  title: string;
  purpose: string;
  status: ConnectionStatus;
  /** Plain-language dependency when not fully connected. */
  dependency?: string;
  /** Intended table columns for discoverability (no fake rows). */
  columns?: readonly string[];
};

export type PlatformNavItem = {
  href: string;
  label: string;
  match?: 'exact' | 'prefix';
  /** Optional nested-item icon (e.g. Messaging). */
  icon?: NavIconName;
};

export type PlatformMenuGroup = {
  id: string;
  number: number;
  label: string;
  /** Compact sidebar link label for the group home page. */
  navLabel: string;
  href: string;
  icon: NavIconName;
  match: 'exact' | 'prefix';
  purpose: string;
  /** Extra sidebar links under this group (distinct routes only). */
  navItems?: readonly PlatformNavItem[];
  tools: readonly PlatformToolDef[];
};

export const CONNECTION_STATUS_LABEL: Record<ConnectionStatus, string> = {
  CONNECTED: 'Connected',
  PARTIALLY_CONNECTED: 'Partially connected',
  NOT_CONNECTED: 'Not connected',
  RESTRICTED: 'Restricted',
  DEFERRED: 'Deferred',
};

export const PLATFORM_MENU_GROUPS: readonly PlatformMenuGroup[] = [
  {
    id: 'overview',
    number: 1,
    label: 'Overview & Action Centre',
    navLabel: 'Overview',
    href: '/platform',
    icon: 'overview',
    match: 'exact',
    purpose:
      'School lifecycle summary, support-access signals, service health and links into outstanding work.',
    tools: [
      {
        id: 'school-lifecycle',
        title: 'School lifecycle summary',
        purpose: 'Registered / pending / ACTIVE counts from the tenant registry.',
        status: 'CONNECTED',
      },
      {
        id: 'support-signals',
        title: 'Support grants & break-glass signals',
        purpose: 'Pending and active grant counts from the support-grant API.',
        status: 'CONNECTED',
      },
      {
        id: 'email-health',
        title: 'Email delivery mode',
        purpose: 'Delivery mode and branded templates from platform email settings.',
        status: 'CONNECTED',
      },
      {
        id: 'action-queue',
        title: 'Unified action queue (TODOs / incidents / gates)',
        purpose: 'Cross-cut operational queue with severity and owners.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Uses readiness links + docs/47 classes; no separate incident product yet.',
      },
      {
        id: 'platform-activity',
        title: 'Platform account activity feed',
        purpose: 'Recent platform-operator logins and privileged actions.',
        status: 'CONNECTED',
        dependency: 'Overview live audit feed.',
      },
    ],
  },
  {
    id: 'schools',
    number: 2,
    label: 'Schools & Tenants',
    navLabel: 'Schools',
    href: '/platform/schools',
    icon: 'students',
    match: 'prefix',
    purpose: 'Control-plane school directory and lifecycle — not pupil records.',
    navItems: [
      { href: '/platform/messaging', label: 'Messaging', match: 'prefix', icon: 'chat' },
    ],
    tools: [
      {
        id: 'directory',
        title: 'School directory',
        purpose: 'Slug, primary host, lifecycle state and join date from the school registry.',
        status: 'CONNECTED',
        columns: ['School', 'Host', 'Lifecycle', 'Joined'],
      },
      {
        id: 'search-filter',
        title: 'Search & filters',
        purpose:
          'Filter by lifecycle (Active / Suspending / Suspended) and joining date windows; search slug/host.',
        status: 'CONNECTED',
        dependency: 'GET /platform/tenants?q= filters slug and host on the control plane.',
      },
      {
        id: 'provisioning',
        title: 'Add school / provisioning',
        purpose: 'Platform owner provisions a school in the lab/local environment.',
        status: 'PARTIALLY_CONNECTED',
        dependency:
          'Create path CONNECTED with audit; step-by-step job UI and production enablement (ALLOW_PROD_PROVISIONING) remain separate.',
        columns: ['School', 'Host', 'Lifecycle', 'Joined'],
      },
      {
        id: 'tenant-db-health',
        title: 'Tenant database & service health',
        purpose: 'Per-school DB connectivity beyond control-plane ready.',
        status: 'CONNECTED',
        dependency: 'GET /platform/cc/tenants/:id/db-health pings the registry-mapped tenant DB only.',
      },
      {
        id: 'select-lifecycle',
        title: 'Selected-school lifecycle',
        purpose: 'ACTIVE ↔ SUSPENDING ↔ SUSPENDED with required reason (⋯ menu + rail).',
        status: 'CONNECTED',
      },
      {
        id: 'select-offboard',
        title: 'Offboard / delete selected school',
        purpose: 'Destructive tenancy end — directory ⋯ menu → Data lifecycle.',
        status: 'RESTRICTED',
        dependency:
          'Hard delete blocked on Schools; dual-control export + recovery safeguards (class D).',
      },
      {
        id: 'select-entitlements',
        title: 'Change modules / entitlements',
        purpose: 'Plan and module limits — directory ⋯ menu → Billing.',
        status: 'DEFERRED',
        dependency: 'OD-37 plan table + commercial entitlements (ADR-015).',
      },
      {
        id: 'select-details',
        title: 'School details, admin profile & plan',
        purpose: 'Directory ⋯ menu + rail registry; admin profile and package via gated paths.',
        status: 'PARTIALLY_CONNECTED',
        dependency:
          'Registry CONNECTED; school-admin profile needs OD-13 grant; subscription package OD-37.',
      },
      {
        id: 'select-message-admin',
        title: 'Message school admin (chat / in-app email)',
        purpose: 'Operator↔school-admin in-app chat from Messaging (control plane).',
        status: 'PARTIALLY_CONNECTED',
        dependency:
          'In-app chat + school inbox CONNECTED; device push / SMS remain deferred (COM-02 / OD-09).',
      },
      {
        id: 'platform-broadcasts',
        title: 'Platform → school broadcasts',
        purpose: 'Fan-out in-app notifications into ACTIVE tenant inboxes.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'In-app channel only until a push vendor is selected.',
      },
      {
        id: 'select-export-backup',
        title: 'Backup / export school data on request',
        purpose: 'Controlled export from directory ⋯ menu when a school admin requests data.',
        status: 'PARTIALLY_CONNECTED',
        dependency:
          'Data lifecycle export + Backup lab sets; Contabo restore deferred (class D).',
      },
    ],
  },
  {
    id: 'users',
    number: 3,
    label: 'Platform Users & Access',
    navLabel: 'Users & access',
    href: '/platform/users',
    icon: 'staff',
    match: 'prefix',
    purpose:
      'Platform administrator directory and MFA coverage. No Platform Provider role is invented.',
    tools: [
      {
        id: 'directory',
        title: 'Platform administrator directory',
        purpose: 'List control-plane accounts (email, status, MFA).',
        status: 'CONNECTED',
        dependency: 'Platform accounts directory — no school-data privilege implied.',
        columns: ['Email', 'Status', 'MFA', 'Created'],
      },
      {
        id: 'roles',
        title: 'Role & permission overview',
        purpose: 'Show approved platform permissions matrix.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Documents linked; no mutable role editor (by design for Target A).',
      },
      {
        id: 'mfa-coverage',
        title: 'MFA coverage',
        purpose: 'Which platform accounts have TOTP enabled.',
        status: 'CONNECTED',
        dependency: 'Directory API returns mfa_enabled; analytics summary aggregates MFA counts.',
      },
      {
        id: 'recovery',
        title: 'Account recovery & access management',
        purpose: 'Break-glass MFA reset and recovery codes.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'MFA enroll/recovery flows exist; operator-assisted recovery UI incomplete.',
      },
      {
        id: 'priv-review',
        title: 'Privileged-access review history',
        purpose: 'Permission-change and privileged session review.',
        status: 'NOT_CONNECTED',
        dependency: 'Queryable privileged-change audit for operators.',
      },
    ],
  },
  {
    id: 'grants',
    number: 4,
    label: 'Support Access & Break-Glass',
    navLabel: 'Support grants',
    href: '/platform/support-grants',
    icon: 'grants',
    match: 'prefix',
    purpose: 'OD-13 support grants, dual-control, break-glass and retrospective review.',
    tools: [
      {
        id: 'request-history',
        title: 'Grant request & history',
        purpose: 'Create and list support grants.',
        status: 'CONNECTED',
      },
      {
        id: 'dual-control',
        title: 'Approval & independent dual-control',
        purpose: 'Independent approve; self-approval denied.',
        status: 'CONNECTED',
      },
      {
        id: 'active-revoke',
        title: 'Active grants, scope, expiry & revocation',
        purpose: 'Revoke and scoped school overview under grant.',
        status: 'CONNECTED',
      },
      {
        id: 'retrospective',
        title: 'Pending retrospective reviews',
        purpose: 'Independent break-glass retrospective after one business day.',
        status: 'CONNECTED',
      },
      {
        id: 'bg-history',
        title: 'Break-glass event history browser',
        purpose: 'Historical break-glass timeline beyond pending list.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Break-glass events are audited; a dedicated history browser is not ready yet.',
      },
    ],
  },
  {
    id: 'analytics',
    number: 5,
    label: 'User Monitor & Analytics',
    navLabel: 'Analytics',
    href: '/platform/analytics',
    icon: 'reports',
    match: 'prefix',
    purpose: 'Authorised aggregates only — no fabricated usage and no password exposure.',
    tools: [
      {
        id: 'school-counts',
        title: 'School counts',
        purpose: 'Registry lifecycle counts (same source as Overview).',
        status: 'CONNECTED',
      },
      {
        id: 'account-counts',
        title: 'Platform / school account counts',
        purpose: 'Active, disabled and newly provisioned accounts.',
        status: 'CONNECTED',
        dependency: 'Platform account totals + MFA coverage from control-plane analytics summary.',
      },
      {
        id: 'login-trends',
        title: 'Login success/failure trends',
        purpose: 'Auth outcome trends over time.',
        status: 'CONNECTED',
        dependency: '7-day platform session counts from platform_sessions (not a SIEM).',
      },
      {
        id: 'mfa-aggregate',
        title: 'MFA coverage aggregates',
        purpose: 'Platform and (grant-scoped) school MFA rates.',
        status: 'CONNECTED',
        dependency: 'platformAccounts.mfaEnabled on analytics summary.',
      },
      {
        id: 'session-anomalies',
        title: 'Authentication & session anomalies',
        purpose: 'Unusual auth patterns.',
        status: 'NOT_CONNECTED',
        dependency: 'Anomaly detection service.',
      },
      {
        id: 'api-usage',
        title: 'API activity & resource trends',
        purpose: 'Service usage and capacity.',
        status: 'NOT_CONNECTED',
        dependency: 'Observability backend not productised for this console.',
      },
    ],
  },
  {
    id: 'security-audit',
    number: 6,
    label: 'Security & Audit',
    navLabel: 'Security & audit',
    href: '/platform/security-audit',
    icon: 'shield',
    match: 'prefix',
    purpose: 'Security-event and administrative audit surfaces for operators.',
    tools: [
      {
        id: 'event-viewer',
        title: 'Security-event viewer',
        purpose: 'Browse securityEvent emissions.',
        status: 'CONNECTED',
        dependency: 'Live security and audit event feed.',
        columns: ['Time', 'Event', 'Code', 'Tenant', 'Outcome'],
      },
      {
        id: 'admin-audit',
        title: 'Administrative audit history',
        purpose: 'Control-plane configuration and grant audits.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'audit_events written for grants; list API for operators not exposed.',
      },
      {
        id: 'auth-denials',
        title: 'Access-denial & authentication events',
        purpose: 'Failed auth and authz denials.',
        status: 'NOT_CONNECTED',
        dependency: 'Queryable denial store / SIEM ship (class A/D ops).',
      },
      {
        id: 'grant-audit',
        title: 'Support-grant & break-glass audit',
        purpose: 'Navigate to grants UI for live grant state; historical browser pending.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Live grants CONNECTED on /platform/support-grants; history API pending.',
      },
      {
        id: 'investigation',
        title: 'Investigation workspace',
        purpose: 'Case notes and alert triage.',
        status: 'DEFERRED',
        dependency: 'Incident product not in Target A scope.',
      },
    ],
  },
  {
    id: 'services',
    number: 7,
    label: 'Modules & Platform Services',
    navLabel: 'Services',
    href: '/platform/services',
    icon: 'layers',
    match: 'prefix',
    purpose: 'Module catalogue and platform service status.',
    navItems: [
      { href: '/platform/integrations', label: 'Integrations & Providers', match: 'prefix', icon: 'layers' },
      { href: '/platform/email', label: 'Email', match: 'prefix', icon: 'email' },
    ],
    tools: [
      {
        id: 'email',
        title: 'Email delivery and templates',
        purpose: 'Outbox / SMTP / disabled modes plus branded system and custom templates.',
        status: 'CONNECTED',
      },
      {
        id: 'module-catalogue',
        title: 'Platform module catalogue',
        purpose: 'List product modules and pilot availability.',
        status: 'CONNECTED',
        dependency: 'GET /platform/cc/modules.',
      },
      {
        id: 'feature-flags',
        title: 'Feature-flag overview',
        purpose: 'Tenant and platform flags.',
        status: 'NOT_CONNECTED',
        dependency: 'Feature-flag service not implemented.',
      },
      {
        id: 'sms-push',
        title: 'SMS / push integrations',
        purpose: 'Configure notification providers.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Wave 7 lab SMS outbox CONNECTED; live vendor and device push still OPEN (OD-09).',
      },
      {
        id: 'webhooks',
        title: 'Integrations & webhooks',
        purpose: 'Outbound webhook status.',
        status: 'NOT_CONNECTED',
        dependency: 'Webhook registry API.',
      },
      {
        id: 'workers',
        title: 'Worker & queue status',
        purpose: 'Background job health.',
        status: 'CONNECTED',
        dependency: 'GET /platform/cc/workers/receipts (Wave 5 queue receipts).',
      },
      {
        id: 'imports',
        title: 'Import / export job status',
        purpose: 'Platform-level job monitor.',
        status: 'NOT_CONNECTED',
        dependency: 'Jobs remain school-scoped today.',
      },
      {
        id: 'storage-av',
        title: 'Object storage & document scanner',
        purpose: 'Storage and ClamAV health.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Local AV/fail-closed exists; Contabo product/region deferred (class D).',
      },
    ],
  },
  {
    id: 'infrastructure',
    number: 7.5,
    label: 'Infrastructure',
    navLabel: 'Infrastructure',
    href: '/platform/infrastructure',
    icon: 'settings',
    match: 'prefix',
    purpose: 'Owner-managed production configuration. Saved values are not live connections.',
    tools: [
      {
        id: 'hosting',
        title: 'Hosting and region',
        purpose: 'Record the provider and region without contacting a host.',
        status: 'CONNECTED',
      },
      {
        id: 'dns',
        title: 'Domain and verification',
        purpose: 'Save a domain and check a verification name. Certificates are not issued here.',
        status: 'CONNECTED',
      },
      {
        id: 'backup-destination',
        title: 'Backup destination',
        purpose: 'Save a local rehearsal path or https endpoint. Off-host recovery stays unverified.',
        status: 'CONNECTED',
      },
      {
        id: 'secrets',
        title: 'Secrets adapter',
        purpose: 'Local sealing can be checked. An external store stays unselected until configured.',
        status: 'CONNECTED',
      },
      {
        id: 'alerts',
        title: 'Alert thresholds and test',
        purpose: 'Save thresholds. A test does not claim delivery.',
        status: 'CONNECTED',
      },
    ],
  },
  {
    id: 'backup',
    number: 8,
    label: 'Backup & Recovery',
    navLabel: 'Backup',
    href: '/platform/backup',
    icon: 'backup',
    match: 'prefix',
    purpose: 'Backup freshness and recovery readiness — Contabo SKU/region remain deferred.',
    tools: [
      {
        id: 'inventory',
        title: 'Backup inventory & freshness',
        purpose: 'List backup sets and age.',
        status: 'CONNECTED',
        dependency: 'Backup set inventory (lab metadata; Contabo destination deferred).',
        columns: ['Set', 'Scope', 'Taken', 'Age', 'Verified'],
      },
      {
        id: 'destination',
        title: 'Destination & retention status',
        purpose: '30-day retention and destination health.',
        status: 'DEFERRED',
        dependency: 'Owner Contabo storage SKU/region + keys (docs/12, class D).',
      },
      {
        id: 'encryption',
        title: 'Encryption / key availability',
        purpose: 'Backup encryption key presence (never show secret values).',
        status: 'RESTRICTED',
        dependency: 'Key material must stay in secrets manager — no browser secret display.',
      },
      {
        id: 'restore-points',
        title: 'Restore-point inventory',
        purpose: 'Selectable restore points.',
        status: 'RESTRICTED',
        dependency: 'Restore actions unsafe without approved drill workflow and dual-control.',
      },
      {
        id: 'drills',
        title: 'Restore-drill history',
        purpose: 'RPO/RTO drill results.',
        status: 'NOT_CONNECTED',
        dependency: 'Drill metrics not recorded in product UI (docs/33 Phase 3).',
      },
    ],
  },
  {
    id: 'data-lifecycle',
    number: 9,
    label: 'Data Lifecycle',
    navLabel: 'Data lifecycle',
    href: '/platform/data-lifecycle',
    icon: 'lifecycle',
    match: 'prefix',
    purpose: 'Export, retention and offboarding — no pupil content exposure for admin convenience.',
    tools: [
      {
        id: 'export-requests',
        title: 'Tenant export requests',
        purpose: 'Request controlled tenant exports.',
        status: 'NOT_CONNECTED',
        dependency: 'Export orchestration + privacy review (OD-12).',
        columns: ['Tenant', 'Requested', 'Status', 'Evidence'],
      },
      {
        id: 'deletion',
        title: 'Data deletion requests',
        purpose: 'Approved deletion with retention checks.',
        status: 'RESTRICTED',
        dependency: 'Destructive ops blocked until authz, approval, retention and recovery safeguards exist.',
      },
      {
        id: 'retention',
        title: 'Retention status',
        purpose: 'Policy vs actual retention per tenant.',
        status: 'NOT_CONNECTED',
        dependency: 'Retention engine not productised.',
      },
      {
        id: 'offboarding',
        title: 'Tenant offboarding workflow',
        purpose: 'Guided offboard with recovery-dependency checks.',
        status: 'RESTRICTED',
        dependency: 'Lifecycle UI + DR dependency checks (class D).',
      },
    ],
  },
  {
    id: 'privacy',
    number: 10,
    label: 'Privacy & Compliance',
    navLabel: 'Privacy',
    href: '/platform/privacy',
    icon: 'privacy',
    match: 'prefix',
    purpose: 'Track privacy decisions and evidence — never invent certifications.',
    tools: [
      {
        id: 'residency',
        title: 'Data residency & jurisdiction',
        purpose: 'OD-11 / residency decision status.',
        status: 'DEFERRED',
        dependency: 'Owner residency fitness before live Nigerian school data claims.',
      },
      {
        id: 'privacy-assessment',
        title: 'Privacy assessment & approval tracking',
        purpose: 'OD-12 privacy / Target B gates.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Status from docs/43–44 and docs/47; no in-app legal workflow.',
      },
      {
        id: 'dpa',
        title: 'Data-processing agreement status',
        purpose: 'DPA tracking per school.',
        status: 'NOT_CONNECTED',
        dependency: 'Commercial/legal artefact store.',
      },
      {
        id: 'retention-policy',
        title: 'Data-retention policy status',
        purpose: 'Published retention policy linkage.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Policy text in docs; enforcement engine pending.',
      },
      {
        id: 'open-decisions',
        title: 'Open privacy/legal decisions',
        purpose: 'Links to OD-12 and related open items.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Canonical docs/17 and docs/47 — not a second tracker.',
      },
    ],
  },
  {
    id: 'billing',
    number: 11,
    label: 'Plans, Entitlements & Billing',
    navLabel: 'Billing',
    href: '/platform/billing',
    icon: 'fees',
    match: 'prefix',
    purpose:
      'MySkolOS subscription administration — distinct from school fee collection from parents.',
    navItems: [
      {
        href: '/platform/payment-setup',
        label: 'School payment setup',
        match: 'prefix',
        icon: 'fees',
      },
    ],
    tools: [
      {
        id: 'catalogue',
        title: 'Plan catalogue',
        purpose: 'SaaS plans and add-ons.',
        status: 'CONNECTED',
        dependency: 'GET /platform/cc/plans — Target A catalogue; OD-37 quotas still open.',
      },
      {
        id: 'subscriptions',
        title: 'School subscription & entitlements',
        purpose: 'Which plan each school is on.',
        status: 'CONNECTED',
        dependency: 'Control-plane subscription records + Wave 9 Paystack SaaS checkout (lab).',
      },
      {
        id: 'quotas',
        title: 'Quotas & usage limits',
        purpose: 'Soft/hard limits per school.',
        status: 'DEFERRED',
        dependency: 'OD quotas still open where listed in docs/17.',
      },
      {
        id: 'invoices',
        title: 'Subscription invoices & billing status',
        purpose: 'Platform invoices (not school fees).',
        status: 'CONNECTED',
        dependency: 'SaaS ledger + paid_paystack / paid_manual; never mixed into school fees.',
      },
      {
        id: 'reconciliation',
        title: 'Payment reconciliation',
        purpose: 'Match platform payments to subscriptions.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Lab Paystack webhook idempotency on SaaS checkouts; live merchant onboarding still open.',
      },
      {
        id: 'school-payment-setup',
        title: 'School Paystack setup requests',
        purpose: 'Act on bank details submitted by school owners for assisted subaccount setup.',
        status: 'CONNECTED',
      },
    ],
  },
  {
    id: 'configuration',
    number: 12,
    label: 'Platform Configuration',
    navLabel: 'Configuration',
    href: '/platform/configuration',
    icon: 'settings',
    match: 'prefix',
    purpose: 'Approved platform-wide settings. Secrets never displayed.',
    navItems: [{ href: '/platform/email', label: 'Email settings', match: 'prefix', icon: 'email' }],
    tools: [
      {
        id: 'email-config',
        title: 'Email configuration',
        purpose: 'Delivery mode, From address, and template editor (password not echoed).',
        status: 'CONNECTED',
      },
      {
        id: 'hosts-origins',
        title: 'Trusted hosts & origins status',
        purpose: 'Show whether trusted-host / CORS env is configured (not secret values).',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Readiness is env/ops; no mutable host editor in browser (OD-07).',
      },
      {
        id: 'integrations',
        title: 'Integration configuration',
        purpose: 'Third-party keys presence indicators only.',
        status: 'RESTRICTED',
        dependency: 'Secrets stay in env/secrets manager — no production credential UI.',
      },
      {
        id: 'env-health',
        title: 'Environment & service configuration health',
        purpose: 'Validate required env gates for Target A.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'security-check / profile docs; not a live mutator.',
      },
      {
        id: 'config-history',
        title: 'Configuration-change history',
        purpose: 'Who changed what.',
        status: 'NOT_CONNECTED',
        dependency: 'Config audit query API.',
      },
    ],
  },
  {
    id: 'operations',
    number: 13,
    label: 'Operations & Incidents',
    navLabel: 'Operations',
    href: '/platform/operations',
    icon: 'ops',
    match: 'prefix',
    purpose: 'Service health and incident register — distinguish real probes from missing monitors.',
    navItems: [
      { href: '/platform/health', label: 'Control-plane health', match: 'prefix', icon: 'health' },
    ],
    tools: [
      {
        id: 'api-health',
        title: 'API & control-plane health',
        purpose: 'Control-plane readiness probe with honest scope.',
        status: 'CONNECTED',
      },
      {
        id: 'db-storage',
        title: 'Database & storage health',
        purpose: 'Tenant DB and object storage.',
        status: 'NOT_CONNECTED',
        dependency: 'Beyond control_plane_only residual risk.',
      },
      {
        id: 'workers',
        title: 'Worker & queue status',
        purpose: 'Background processing.',
        status: 'NOT_CONNECTED',
        dependency: 'Worker status API for operators.',
      },
      {
        id: 'incidents',
        title: 'Incident register',
        purpose: 'Open incidents and ownership.',
        status: 'NOT_CONNECTED',
        dependency: 'Incident management product (class D).',
        columns: ['ID', 'Severity', 'Status', 'Owner', 'Updated'],
      },
      {
        id: 'error-trends',
        title: 'Error & failure trends',
        purpose: 'Aggregated failure rates.',
        status: 'NOT_CONNECTED',
        dependency: 'Observability backend.',
      },
      {
        id: 'maintenance',
        title: 'Maintenance & degradation records',
        purpose: 'Planned maintenance windows.',
        status: 'NOT_CONNECTED',
        dependency: 'Maintenance calendar service.',
      },
    ],
  },
  {
    id: 'releases',
    number: 14,
    label: 'Releases & Maintenance',
    navLabel: 'Releases',
    href: '/platform/releases',
    icon: 'releases',
    match: 'prefix',
    purpose: 'Version and acceptance evidence — no unsafe deploy/rollback buttons.',
    tools: [
      {
        id: 'version',
        title: 'Application version',
        purpose: 'Build/version label for operators.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Package version shown where available; no CI deploy linkage.',
      },
      {
        id: 'migrations',
        title: 'Migration status',
        purpose: 'Control and school migration posture.',
        status: 'NOT_CONNECTED',
        dependency: 'Migration rehearsal evidence is ops/docs, not live mutate UI.',
      },
      {
        id: 'acceptance',
        title: 'Release acceptance evidence',
        purpose: 'Links to gate evidence.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'docs/13 / docs/47 evidence — not remote CI claim.',
      },
      {
        id: 'deploy-actions',
        title: 'Deploy / rollback actions',
        purpose: 'Production-changing controls.',
        status: 'RESTRICTED',
        dependency: 'Unsafe without approved release workflow (Phase 4–6).',
      },
      {
        id: 'windows',
        title: 'Maintenance windows & announcements',
        purpose: 'Schedule operator announcements.',
        status: 'NOT_CONNECTED',
        dependency: 'Announcement service for platform operators.',
      },
    ],
  },
  {
    id: 'reports',
    number: 15,
    label: 'Reports & Exports',
    navLabel: 'Reports',
    href: '/platform/reports',
    icon: 'reports',
    match: 'prefix',
    purpose: 'Platform-level aggregates only — no tenant data leak via convenience exports.',
    tools: [
      {
        id: 'lifecycle-report',
        title: 'School lifecycle report',
        purpose: 'Export registry lifecycle summary.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'On-screen registry metrics CONNECTED; file export API pending.',
      },
      {
        id: 'usage-report',
        title: 'Account & usage aggregates',
        purpose: 'Authorised usage summaries.',
        status: 'NOT_CONNECTED',
        dependency: 'Analytics pipeline + privacy design.',
      },
      {
        id: 'security-trends',
        title: 'Security & incident trends',
        purpose: 'Trend reports for operators.',
        status: 'NOT_CONNECTED',
        dependency: 'Queryable security store.',
      },
      {
        id: 'export-history',
        title: 'Controlled export history',
        purpose: 'Who exported what.',
        status: 'RESTRICTED',
        dependency: 'Export audit + dual-control before enabling downloads of sensitive aggregates.',
      },
    ],
  },
  {
    id: 'readiness',
    number: 16,
    label: 'TODOs & Readiness',
    navLabel: 'TODOs & readiness',
    href: '/platform/readiness',
    icon: 'assessments',
    match: 'prefix',
    purpose: 'Operational view of docs/47 classes A–F — not a competing tracker.',
    tools: [
      {
        id: 'class-a',
        title: 'Security / staging tasks (class A)',
        purpose: 'Staging security gates from docs/47.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Surfaced from canonical docs; live host evidence still owner-owned.',
      },
      {
        id: 'class-c',
        title: 'Platform-provider TODOs (class C)',
        purpose: 'Dashboard depth items.',
        status: 'PARTIALLY_CONNECTED',
      },
      {
        id: 'class-d',
        title: 'Production deployment gates (class D)',
        purpose: 'Contabo / Target B / CI gates.',
        status: 'PARTIALLY_CONNECTED',
        dependency: 'Not automatic application blockers.',
      },
      {
        id: 'deferred',
        title: 'Deferred features (class E)',
        purpose: 'P1 and deferred scope.',
        status: 'PARTIALLY_CONNECTED',
      },
      {
        id: 'owner-decisions',
        title: 'Owner decisions (class F)',
        purpose: 'Items needing explicit owner input.',
        status: 'PARTIALLY_CONNECTED',
      },
    ],
  },
  {
    id: 'docs',
    number: 17,
    label: 'Documentation & Runbooks',
    navLabel: 'Documentation',
    href: '/platform/docs',
    icon: 'documents',
    match: 'prefix',
    purpose: 'Navigable links to canonical repository documents — no invented docs.',
    tools: [
      {
        id: 'canonical-index',
        title: 'Canonical document index',
        purpose: 'Links to charter, architecture, security, modules, ops and readiness.',
        status: 'CONNECTED',
      },
      {
        id: 'in-app-viewer',
        title: 'In-app Markdown browser',
        purpose: 'Render docs inside the console.',
        status: 'DEFERRED',
        dependency: 'Optional later; filesystem links suffice for Target A.',
      },
    ],
  },
  {
    id: 'account',
    number: 18,
    label: 'My Account & Administration',
    navLabel: 'My account',
    href: '/platform/account',
    icon: 'account',
    match: 'prefix',
    purpose: 'Current platform administrator profile, MFA and session controls.',
    tools: [
      {
        id: 'profile',
        title: 'Current profile',
        purpose: 'Email, account id, MFA flag from session.',
        status: 'CONNECTED',
      },
      {
        id: 'mfa',
        title: 'MFA & account security',
        purpose: 'Mandatory TOTP enrollment and management.',
        status: 'CONNECTED',
      },
      {
        id: 'session',
        title: 'Session management',
        purpose: 'Sign out current platform session.',
        status: 'CONNECTED',
      },
      {
        id: 'notifications',
        title: 'Notification preferences',
        purpose: 'Operator notification channels.',
        status: 'NOT_CONNECTED',
        dependency: 'No preference store for platform operators yet.',
      },
      {
        id: 'security-history',
        title: 'Account-security history',
        purpose: 'Own login/MFA change history.',
        status: 'NOT_CONNECTED',
        dependency: 'Per-account security event query.',
      },
    ],
  },
] as const;

export function getPlatformMenuGroup(id: string): PlatformMenuGroup | undefined {
  return PLATFORM_MENU_GROUPS.find((g) => g.id === id);
}

export function getPlatformMenuGroupByHref(pathname: string): PlatformMenuGroup | undefined {
  const exact = PLATFORM_MENU_GROUPS.find(
    (g) => g.match === 'exact' && (pathname === g.href || pathname === `${g.href}/`),
  );
  if (exact) return exact;
  const nested = PLATFORM_MENU_GROUPS.flatMap((g) =>
    (g.navItems ?? []).map((n) => ({ group: g, item: n })),
  ).find(
    ({ item }) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  if (nested) return nested.group;
  return PLATFORM_MENU_GROUPS.filter((g) => g.match === 'prefix').find(
    (g) => pathname === g.href || pathname.startsWith(`${g.href}/`),
  );
}

export function countToolsByStatus(
  group: PlatformMenuGroup,
): Record<ConnectionStatus, number> {
  const counts: Record<ConnectionStatus, number> = {
    CONNECTED: 0,
    PARTIALLY_CONNECTED: 0,
    NOT_CONNECTED: 0,
    RESTRICTED: 0,
    DEFERRED: 0,
  };
  for (const t of group.tools) counts[t.status] += 1;
  return counts;
}

export function platformNavPathIsActive(
  pathname: string,
  href: string,
  match: 'exact' | 'prefix' = 'prefix',
): boolean {
  if (match === 'exact' || href === '/platform') {
    return pathname === '/platform' || pathname === '/platform/';
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
