'use client';

import {
  FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { ccGet, ccPost } from '@/lib/platform-cc-api';
import {
  CONNECTION_STATUS_LABEL,
  type ConnectionStatus,
} from '@/lib/platform-control-centre';
import { ConnectionBadge } from '../cc-components';
import { PlatformTableRegion } from '../platform-desk';
import { composePrimaryHost } from '@myskolos/db/primary-host';

export type SchoolUsageSnapshot = {
  studentsCount: number;
  teachersCount: number;
  guardiansCount: number;
  staffCount: number;
  schoolAccountsActive: number;
  lastRefreshedAt: string | null;
  lastJobStatus: string;
  lastErrorCode: string;
};

export type SchoolRow = {
  id: string;
  slug: string;
  display_name?: string;
  lifecycle_state: string;
  primary_host: string;
  /** ISO join/provision timestamp from control-plane tenants.created_at */
  created_at?: string | null;
  usage?: SchoolUsageSnapshot;
};

const STANDARD_LIFECYCLES = ['ACTIVE', 'SUSPENDING', 'SUSPENDED'] as const;

type JoinFilter =
  | 'all'
  | 'newest'
  | 'oldest'
  | 'last_7'
  | 'last_30'
  | 'last_90';

function parseJoinDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatJoinDate(value: string | null | undefined): string {
  const d = parseJoinDate(value);
  if (!d) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

type SchoolAction = {
  id: string;
  title: string;
  purpose: string;
  status: ConnectionStatus;
  gate: string;
  href?: string;
  hrefLabel?: string;
};

type RegistrySchoolApi = {
  id: string;
  slug: string;
  displayName: string;
  lifecycleState: string;
  primaryHost: string;
  createdAt: string;
  usage: SchoolUsageSnapshot;
};

function mapRegistrySchool(row: RegistrySchoolApi): SchoolRow {
  return {
    id: row.id,
    slug: row.slug,
    display_name: row.displayName,
    lifecycle_state: row.lifecycleState,
    primary_host: row.primaryHost,
    created_at: row.createdAt,
    usage: row.usage,
  };
}

function slugifySchoolName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function primaryHostForSlug(slug: string, trustedHostSuffix: string): string {
  const s = slugifySchoolName(slug);
  if (!s) return '';
  return composePrimaryHost(s, trustedHostSuffix || '.localhost');
}

/** Nest often wraps `{ code, message }` inside `message`. */
function extractApiErrorMessage(body: Record<string, unknown> | null, fallback: string): string {
  if (!body) return fallback;
  const m = body.message;
  if (typeof m === 'string' && m.trim()) return m;
  if (Array.isArray(m)) {
    const parts = m.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    if (parts.length) return parts.join('; ');
  }
  if (m && typeof m === 'object') {
    const nested = m as Record<string, unknown>;
    if (typeof nested.message === 'string' && nested.message.trim()) return nested.message;
    if (typeof nested.code === 'string' && nested.code.trim()) return nested.code;
  }
  if (typeof body.code === 'string' && body.code.trim()) return body.code;
  return fallback;
}

function AddSchoolModal({
  onClose,
  onCreated,
  trustedHostSuffix,
}: {
  onClose: () => void;
  onCreated: (row: SchoolRow, note?: string) => void;
  trustedHostSuffix: string;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [displayName, setDisplayName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const primaryHost =
    primaryHostForSlug(slug, trustedHostSuffix) ||
    primaryHostForSlug(displayName, trustedHostSuffix);

  useEffect(() => {
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  function onDisplayNameChange(value: string) {
    setDisplayName(value);
    if (!slugTouched) setSlug(slugifySchoolName(value));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const effectiveSlug = slugifySchoolName(slug) || slugifySchoolName(displayName);
    const host = primaryHostForSlug(effectiveSlug, trustedHostSuffix);
    if (!effectiveSlug || !host) {
      setErr('School name is required to build a primary host under your trusted domain suffix.');
      setBusy(false);
      return;
    }
    try {
      const res = await browserApi('/platform/tenants', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          displayName: displayName.trim(),
          slug: effectiveSlug,
          primaryHost: host,
          ownerName: ownerName.trim(),
          ownerEmail: ownerEmail.trim(),
          ownerPhone: ownerPhone.trim(),
        }),
      });
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok) {
        setErr(
          extractApiErrorMessage(
            body,
            res.status === 403
              ? 'Provisioning blocked (production gate or session).'
              : 'Unable to provision school. Check host, owner details, and uniqueness.',
          ),
        );
        return;
      }
      const tenant = body?.tenant as SchoolRow | undefined;
      if (!tenant?.id) {
        setErr('Provision response missing tenant.');
        return;
      }
      const inviteNote =
        typeof body?.ownerInviteError === 'string' && body.ownerInviteError
          ? `School created, but owner invite failed: ${body.ownerInviteError}`
          : undefined;
      onCreated(tenant, inviteNote);
      onClose();
    } catch {
      setErr('Unable to provision school.');
    } finally {
      setBusy(false);
    }
  }

  const canSubmit =
    !!displayName.trim() &&
    !!(primaryHostForSlug(slug, trustedHostSuffix) ||
      primaryHostForSlug(displayName, trustedHostSuffix)) &&
    !!ownerName.trim() &&
    !!ownerEmail.trim() &&
    !!ownerPhone.trim();

  return (
    <div className="ms-schools-modal-root" role="presentation">
      <button
        type="button"
        className="ms-schools-modal-backdrop"
        aria-label="Close add school"
        onClick={onClose}
      />
      <div
        className="ms-schools-modal ms-schools-modal--compact"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="ms-schools-modal-hero">
          <div className="ms-schools-modal-hero-main">
            <span className="ms-schools-modal-avatar" aria-hidden="true">
              +
            </span>
            <div className="ms-schools-modal-hero-copy">
              <p className="ms-schools-modal-kicker">Provision</p>
              <h2 id={titleId}>Add school</h2>
              <p className="ms-schools-modal-host">
                Owner gets a MySkolOS welcome email and WhatsApp outbox message with activate link
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="ms-schools-modal-close"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <form className="ms-schools-modal-body" onSubmit={onSubmit}>
          {err ? <Alert tone="error">{err}</Alert> : null}
          <TextField
            id="add-school-name"
            label="School name"
            value={displayName}
            onChange={(ev) => onDisplayNameChange(ev.target.value)}
            required
            placeholder="Sunrise Academy"
            hint="Public school name stored on the tenant registry (required)."
          />
          <TextField
            id="add-school-slug"
            label="Slug (auto from school name)"
            value={slug}
            onChange={(ev) => {
              setSlugTouched(true);
              setSlug(slugifySchoolName(ev.target.value) || ev.target.value);
            }}
            placeholder="sunrise-academy"
            hint="Lowercase letters, numbers, and hyphens only — used to derive the school hostname."
          />
          <TextField
            id="add-school-host"
            label="Primary host (from slug)"
            value={primaryHost || '—'}
            readOnly
            required
            placeholder="sunrise-academy.myskolos.com"
            hint="Path A sign-in host for this school (read-only; derived from slug and TRUSTED_HOST_SUFFIX)."
          />
          <TextField
            id="add-owner-name"
            label="School owner name"
            value={ownerName}
            onChange={(ev) => setOwnerName(ev.target.value)}
            required
            placeholder="Ada Okonkwo"
            hint="Full name of the first school owner (welcome email and invite)."
          />
          <TextField
            id="add-owner-email"
            label="School owner email"
            type="email"
            value={ownerEmail}
            onChange={(ev) => setOwnerEmail(ev.target.value)}
            required
            placeholder="ada@sunrise.example"
            hint="Owner’s email for activate link and school-local account (this tenant only)."
          />
          <TextField
            id="add-owner-phone"
            label="School owner phone (WhatsApp)"
            value={ownerPhone}
            onChange={(ev) => setOwnerPhone(ev.target.value)}
            required
            placeholder="+2348012345678"
            hint="E.164-style number for lab WhatsApp outbox (e.g. +2348012345678)."
          />
          <p className="ms-schools-filter-hint">
            Lab host is always <code>{'{slug}'}.test.localhost</code> (not a bare{' '}
            <code>.test.localhost</code>). Welcome WhatsApp is lab outbox until a vendor is chosen
            (OD-09). Email follows platform email settings.
          </p>
          <div className="ms-schools-life-footer">
            <button type="button" className="ms-schools-modal-done" onClick={onClose}>
              Cancel
            </button>
            <Button type="submit" disabled={busy || !canSubmit}>
              {busy ? 'Provisioning…' : 'Create school'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function schoolProviderActions(school: SchoolRow): SchoolAction[] {
  const q = `tenantId=${encodeURIComponent(school.id)}`;
  return [
    {
      id: 'offboard',
      title: 'Offboard / delete school',
      purpose: 'End the tenancy after export and retention checks.',
      status: 'RESTRICTED',
      gate: 'Hard delete is blocked here. Use Data lifecycle (export first, dual-control).',
      href: `/platform/data-lifecycle?${q}`,
      hrefLabel: 'Open Data lifecycle',
    },
    {
      id: 'entitlements',
      title: 'Change modules / entitlements',
      purpose: 'Adjust which modules and plan limits this school may use.',
      status: 'DEFERRED',
      gate: 'Plan table and entitlement enforcement wait on OD-37 / commercial model.',
      href: `/platform/billing?${q}`,
      hrefLabel: 'Open Billing',
    },
    {
      id: 'details',
      title: 'School details, admin profile & plan',
      purpose: 'Registry and B4 counts in this modal; row-level admin profile needs OD-13 grant.',
      status: 'CONNECTED',
      gate: 'B4 rollups and registry facts below. Named admin/pupil rows still require a support grant.',
      href: `/platform/support-grants?${q}`,
      hrefLabel: 'Request support grant',
    },
    {
      id: 'message-admin',
      title: 'Message admin (chat / in-app email)',
      purpose: 'Contact the school admin from the control plane (in-app).',
      status: 'PARTIALLY_CONNECTED',
      gate: 'Opens Messaging. Device push / SMS still deferred (OD-09).',
      href: `/platform/messaging?${q}`,
      hrefLabel: 'Open Messaging',
    },
    {
      id: 'export-backup',
      title: 'Backup / export school data',
      purpose: 'Fulfil a school-admin request for a controlled data export.',
      status: 'PARTIALLY_CONNECTED',
      gate: 'Data lifecycle export + Backup lab sets; Contabo restore deferred (class D).',
      href: `/platform/data-lifecycle?${q}`,
      hrefLabel: 'Open export workflow',
    },
  ];
}

function SchoolDetailModal({
  school,
  onClose,
  toState,
  setToState,
  reason,
  setReason,
  busy,
  err,
  msg,
  onLifecycleSubmit,
  onUsageRefresh,
  onDbHealth,
  usageBusy,
  dbReachable,
}: {
  school: SchoolRow;
  onClose: () => void;
  toState: string;
  setToState: (v: string) => void;
  reason: string;
  setReason: (v: string) => void;
  busy: boolean;
  err: string | null;
  msg: string;
  onLifecycleSubmit: (e: FormEvent) => void;
  onUsageRefresh: () => void;
  onDbHealth: () => void;
  usageBusy: boolean;
  dbReachable: boolean | null;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const actions = schoolProviderActions(school);
  const monogram = school.slug.slice(0, 2).toUpperCase();

  useEffect(() => {
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div className="ms-schools-modal-root" role="presentation">
      <button
        type="button"
        className="ms-schools-modal-backdrop"
        aria-label="Close school detail"
        onClick={onClose}
      />
      <div
        className="ms-schools-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="ms-schools-modal-hero">
          <div className="ms-schools-modal-hero-main">
            <span className="ms-schools-modal-avatar" aria-hidden="true">
              {monogram}
            </span>
            <div className="ms-schools-modal-hero-copy">
              <p className="ms-schools-modal-kicker">School workspace</p>
              <h2 id={titleId}>{school.display_name?.trim() || school.slug}</h2>
              <p className="ms-schools-modal-host">{school.primary_host}</p>
            </div>
          </div>
          <div className="ms-schools-modal-hero-aside">
            <span
              className="ms-schools-life-chip"
              data-state={school.lifecycle_state}
            >
              {school.lifecycle_state}
            </span>
            <button
              ref={closeRef}
              type="button"
              className="ms-schools-modal-close"
              aria-label="Close"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>

        <div className="ms-schools-modal-body">
          <dl className="ms-schools-metrics" aria-label="Registry summary">
            <div>
              <dt>Primary host</dt>
              <dd>
                <code>{school.primary_host}</code>
              </dd>
            </div>
            <div>
              <dt>Lifecycle</dt>
              <dd>
                <span className="ms-schools-life-chip ms-schools-life-chip--sm" data-state={school.lifecycle_state}>
                  {school.lifecycle_state}
                </span>
              </dd>
            </div>
            <div className="ms-schools-metrics-span">
              <dt>Tenant id</dt>
              <dd>
                <code className="ms-schools-id">{school.id}</code>
              </dd>
            </div>
          </dl>

          <section className="ms-schools-panel" aria-labelledby="modal-b4-heading">
            <header className="ms-schools-panel-head-inline">
              <div>
                <h3 id="modal-b4-heading">Population rollups (B4)</h3>
                <p>Aggregate counts only — not individual pupil or staff records</p>
              </div>
              <ConnectionBadge status="CONNECTED" />
            </header>
            {school.usage ? (
              <dl className="ms-schools-metrics" aria-label="Usage aggregates">
                <div>
                  <dt>Active accounts</dt>
                  <dd>{school.usage.schoolAccountsActive}</dd>
                </div>
                <div>
                  <dt>Students</dt>
                  <dd>{school.usage.studentsCount}</dd>
                </div>
                <div>
                  <dt>Teachers</dt>
                  <dd>{school.usage.teachersCount}</dd>
                </div>
                <div>
                  <dt>Guardians</dt>
                  <dd>{school.usage.guardiansCount}</dd>
                </div>
                <div>
                  <dt>Staff</dt>
                  <dd>{school.usage.staffCount}</dd>
                </div>
                <div className="ms-schools-metrics-span">
                  <dt>Rollup status</dt>
                  <dd>
                    {school.usage.lastJobStatus}
                    {school.usage.lastErrorCode ? ` · ${school.usage.lastErrorCode}` : ''}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="ms-schools-filter-hint">No rollup yet. Refresh to pull counts from the school DB.</p>
            )}
            <div className="ms-schools-life-footer">
              <p>
                DB health:{' '}
                {dbReachable === null ? 'Not checked' : dbReachable ? 'Reachable' : 'Unreachable'}
              </p>
              <div className="ms-cc-page-actions">
                <Button type="button" variant="secondary" disabled={usageBusy} onClick={onDbHealth}>
                  Check DB
                </Button>
                <Button type="button" disabled={usageBusy} onClick={onUsageRefresh}>
                  {usageBusy ? 'Refreshing…' : 'Refresh rollups'}
                </Button>
              </div>
            </div>
          </section>

          {err ? <Alert tone="error">{err}</Alert> : null}
          {msg ? <Alert tone="info">{msg}</Alert> : null}

          <section className="ms-schools-panel" aria-labelledby="modal-life-heading">
            <header className="ms-schools-panel-head-inline">
              <div>
                <h3 id="modal-life-heading">Lifecycle transition</h3>
                <p>Safe set only: ACTIVE ↔ SUSPENDING ↔ SUSPENDED</p>
              </div>
              <ConnectionBadge status="CONNECTED" />
            </header>
            <form className="ms-schools-life-form" onSubmit={onLifecycleSubmit}>
              <div className="ms-schools-life-grid">
                <div className="ms-schools-field">
                  <label className="ms-label" htmlFor="modal-life-state">
                    Transition to
                  </label>
                  <SelectMenu id="modal-life-state" className="ms-input" value={toState} onChange={setToState} options={[{ value: "SUSPENDING", label: "SUSPENDING" }, { value: "SUSPENDED", label: "SUSPENDED" }, { value: "ACTIVE", label: "ACTIVE" }]} />
                </div>
                <div className="ms-schools-field ms-schools-field--grow">
                  <TextField
                    id="modal-life-reason"
                    label="Reason"
                    value={reason}
                    onChange={(ev) => setReason(ev.target.value)}
                    required
                    placeholder="Billing hold — owner notified"
                    hint="Audited explanation for this lifecycle change (required)."
                  />
                </div>
              </div>
              <div className="ms-schools-life-footer">
                <p>Audited control-plane change · reason required</p>
                <Button type="submit" disabled={busy}>
                  {busy ? 'Applying…' : 'Apply transition'}
                </Button>
              </div>
            </form>
          </section>

          <section className="ms-schools-panel" aria-labelledby="modal-actions-heading">
            <header className="ms-schools-panel-head-inline">
              <div>
                <h3 id="modal-actions-heading">Provider actions</h3>
                <p>Gated workflows for this school — honest connection status</p>
              </div>
            </header>
            <ul className="ms-schools-action-grid">
              {actions.map((action) => {
                const actionable =
                  action.status === 'CONNECTED' || action.status === 'PARTIALLY_CONNECTED';
                return (
                  <li
                    key={action.id}
                    className="ms-schools-action-tile"
                    data-status={action.status}
                  >
                    <div className="ms-schools-action-tile-top">
                      <h4>{action.title}</h4>
                      <ConnectionBadge status={action.status} />
                    </div>
                    <p className="ms-schools-action-tile-purpose">{action.purpose}</p>
                    <p className="ms-schools-action-tile-gate">
                      <span>{CONNECTION_STATUS_LABEL[action.status]}</span>
                      {action.gate}
                    </p>
                    {action.href && action.hrefLabel ? (
                      <Link
                        className={
                          actionable
                            ? 'ms-schools-action-cta'
                            : 'ms-schools-action-cta ms-schools-action-cta--muted'
                        }
                        href={action.href}
                      >
                        {action.hrefLabel}
                      </Link>
                    ) : (
                      <span className="ms-schools-action-unavailable">No workflow route yet</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <footer className="ms-schools-modal-foot">
          <p>Control-plane only · no pupil or fee records in this view</p>
          <button type="button" className="ms-schools-modal-done" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}

/**
 * School directory: selectable rows open a detail modal with lifecycle + gated provider actions.
 */
export function SchoolsWorkspace({
  tenants: initialTenants,
  trustedHostSuffix,
}: {
  tenants: SchoolRow[];
  trustedHostSuffix: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQ = searchParams.get('q')?.trim() ?? '';

  const [tenants, setTenants] = useState(initialTenants);
  const [q, setQ] = useState(urlQ);
  const [lifecycle, setLifecycle] = useState('all');
  const [joinFilter, setJoinFilter] = useState<JoinFilter>('newest');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [toState, setToState] = useState('SUSPENDING');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [usageBusy, setUsageBusy] = useState(false);
  const [dbReachable, setDbReachable] = useState<boolean | null>(null);

  useEffect(() => {
    setTenants(initialTenants);
  }, [initialTenants]);

  useEffect(() => {
    setQ(urlQ);
  }, [urlQ]);

  const lifecycleOptions = useMemo(() => {
    const set = new Set<string>([...STANDARD_LIFECYCLES]);
    for (const t of tenants) {
      if (t.lifecycle_state) set.add(t.lifecycle_state);
    }
    return [...set].sort((a, b) => {
      const ai = STANDARD_LIFECYCLES.indexOf(a as (typeof STANDARD_LIFECYCLES)[number]);
      const bi = STANDARD_LIFECYCLES.indexOf(b as (typeof STANDARD_LIFECYCLES)[number]);
      if (ai >= 0 || bi >= 0) {
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.localeCompare(b);
      }
      return a.localeCompare(b);
    });
  }, [tenants]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    const rows = tenants.filter((t) => {
      if (lifecycle !== 'all' && t.lifecycle_state !== lifecycle) return false;

      const joined = parseJoinDate(t.created_at);
      if (joinFilter === 'last_7' || joinFilter === 'last_30' || joinFilter === 'last_90') {
        if (!joined) return false;
        const windowDays =
          joinFilter === 'last_7' ? 7 : joinFilter === 'last_30' ? 30 : 90;
        if (now - joined.getTime() > windowDays * dayMs) return false;
      }

      if (!needle) return true;
      return (
        t.slug.toLowerCase().includes(needle) ||
        t.primary_host.toLowerCase().includes(needle) ||
        t.lifecycle_state.toLowerCase().includes(needle)
      );
    });

    const sorted = [...rows];
    sorted.sort((a, b) => {
      const da = parseJoinDate(a.created_at)?.getTime() ?? 0;
      const db = parseJoinDate(b.created_at)?.getTime() ?? 0;
      if (joinFilter === 'oldest') return da - db || a.slug.localeCompare(b.slug);
      // newest / all / recency windows: newest joining date first
      return db - da || a.slug.localeCompare(b.slug);
    });
    return sorted;
  }, [tenants, q, lifecycle, joinFilter]);

  const selected = selectedId ? tenants.find((t) => t.id === selectedId) ?? null : null;

  function openSchool(id: string) {
    setSelectedId(id);
    setErr(null);
    setMsg('');
    setReason('');
    setDbReachable(null);
  }

  function closeModal() {
    setSelectedId(null);
    setErr(null);
    setMsg('');
  }

  async function reloadTenants() {
    const data = await ccGet<{ schools: RegistrySchoolApi[] }>('/schools/registry');
    setTenants(data.schools.map(mapRegistrySchool));
    router.refresh();
  }

  async function refreshSelectedUsage() {
    if (!selectedId) return;
    setUsageBusy(true);
    setErr(null);
    try {
      await ccPost(`/tenants/${selectedId}/usage/refresh`, {});
      await reloadTenants();
      setMsg('Rollup refreshed for this school.');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Rollup refresh failed');
    } finally {
      setUsageBusy(false);
    }
  }

  async function checkSelectedDbHealth() {
    if (!selectedId) return;
    setUsageBusy(true);
    setErr(null);
    try {
      const res = await ccGet<{ reachable: boolean }>(`/tenants/${selectedId}/db-health`);
      setDbReachable(res.reachable === true);
    } catch {
      setDbReachable(false);
    } finally {
      setUsageBusy(false);
    }
  }

  async function onLifecycleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    setErr(null);
    setMsg('');
    setBusy(true);
    try {
      await ccPost(`/tenants/${selectedId}/lifecycle`, { toState, reason }, 200);
      setMsg(`Lifecycle updated to ${toState}.`);
      setReason('');
      await reloadTenants();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="ms-schools-workspace ms-desk-panel"
      aria-labelledby="schools-registry-heading"
    >
      <header className="ms-schools-panel-head">
        <div>
          <h2 id="schools-registry-heading">School directory</h2>
          <p>Select a school to open its detail modal — lifecycle and provider actions in full view.</p>
        </div>
        <div className="ms-schools-head-actions">
          <p className="ms-schools-count" aria-live="polite">
            {filtered.length} of {tenants.length}
          </p>
          <button type="button" className="ms-schools-row-btn" onClick={() => setAddOpen(true)}>
            Add school
          </button>
        </div>
      </header>

      <div className="ms-schools-toolbar" role="search">
        <div className="ms-schools-field ms-schools-field--grow">
          <label className="ms-label" htmlFor="school-filter-q">
            Search
          </label>
          <input
            id="school-filter-q"
            className="ms-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Slug, host, or state"
            autoComplete="off"
          />
        </div>
        <div className="ms-schools-field">
          <label className="ms-label" htmlFor="school-filter-life">
            Lifecycle
          </label>
                    <SelectMenu
            id="school-filter-life"
            className="ms-input"
            value={lifecycle}
            onChange={setLifecycle}
            options={[
              { value: 'all', label: 'All states' },
              ...STANDARD_LIFECYCLES.map((l) => ({
                value: l,
                label:
                  l === 'ACTIVE' ? 'Active' : l === 'SUSPENDING' ? 'Suspending' : 'Suspended',
              })),
              ...lifecycleOptions
                .filter((l) => !(STANDARD_LIFECYCLES as readonly string[]).includes(l))
                .map((l) => ({ value: l, label: l })),
            ]}
          />
        </div>
        <div className="ms-schools-field">
          <label className="ms-label" htmlFor="school-filter-join">
            Joining date
          </label>
          <SelectMenu id="school-filter-join" className="ms-input" value={joinFilter} onChange={(v) => setJoinFilter(v as JoinFilter)} options={[{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "last_7", label: "Joined last 7 days" }, { value: "last_30", label: "Joined last 30 days" }, { value: "last_90", label: "Joined last 90 days" }, { value: "all", label: "All dates (newest)" }]} />
        </div>
      </div>
      <p className="ms-schools-filter-hint">
        Filters apply to the loaded registry in this browser. Lifecycle always includes Active,
        Suspending, and Suspended. Joining date uses control-plane <code>created_at</code>.
      </p>

      {msg && !selectedId ? <Alert tone="info">{msg}</Alert> : null}

      {filtered.length === 0 ? (
        <p className="ms-empty">No schools match this filter.</p>
      ) : (
        <PlatformTableRegion className="ms-schools-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">School</th>
                <th scope="col">Host</th>
                <th scope="col">Lifecycle</th>
                <th scope="col">Joined</th>
                <th scope="col">Accounts</th>
                <th scope="col">Students</th>
                <th scope="col">Rollup</th>
                <th scope="col" className="ms-schools-actions-col">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => {
                const active = t.id === selectedId;
                return (
                  <tr
                    key={t.id}
                    data-selected={active ? 'true' : undefined}
                    className="ms-schools-row"
                    tabIndex={0}
                    aria-label={`Open ${t.slug}`}
                    onClick={() => openSchool(t.id)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        openSchool(t.id);
                      }
                    }}
                  >
                    <td>
                      <button
                        type="button"
                        className="ms-schools-name-btn"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          openSchool(t.id);
                        }}
                      >
                        {t.slug}
                      </button>
                    </td>
                    <td>
                      <code>{t.primary_host}</code>
                    </td>
                    <td>
                      <span className="ms-sg-status">{t.lifecycle_state}</span>
                    </td>
                    <td>
                      {parseJoinDate(t.created_at) ? (
                        <time dateTime={parseJoinDate(t.created_at)!.toISOString()}>
                          {formatJoinDate(t.created_at)}
                        </time>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{t.usage?.schoolAccountsActive ?? '—'}</td>
                    <td>{t.usage?.studentsCount ?? '—'}</td>
                    <td>{t.usage?.lastJobStatus ?? '—'}</td>
                    <td
                      className="ms-schools-actions-col"
                      onClick={(ev) => ev.stopPropagation()}
                      onKeyDown={(ev) => ev.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="ms-schools-row-btn"
                        aria-haspopup="dialog"
                        onClick={() => openSchool(t.id)}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </PlatformTableRegion>
      )}

      {selected ? (
        <SchoolDetailModal
          school={selected}
          onClose={closeModal}
          toState={toState}
          setToState={setToState}
          reason={reason}
          setReason={setReason}
          busy={busy}
          err={err}
          msg={msg}
          onLifecycleSubmit={onLifecycleSubmit}
          onUsageRefresh={() => void refreshSelectedUsage()}
          onDbHealth={() => void checkSelectedDbHealth()}
          usageBusy={usageBusy}
          dbReachable={dbReachable}
        />
      ) : null}

      {addOpen ? (
        <AddSchoolModal
          trustedHostSuffix={trustedHostSuffix}
          onClose={() => setAddOpen(false)}
          onCreated={(row, note) => {
            setTenants((prev) => [row, ...prev.filter((t) => t.id !== row.id)]);
            setMsg(
              note ||
                `School ${row.slug} provisioned at ${row.primary_host} (${row.lifecycle_state}).`,
            );
            setSelectedId(row.id);
            void router.refresh();
          }}
        />
      ) : null}
    </section>
  );
}
