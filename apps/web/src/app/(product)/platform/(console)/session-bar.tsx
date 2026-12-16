'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { browserApi } from '@/lib/browser-api';
import { getPlatformMenuGroupByHref } from '@/lib/platform-control-centre';

/** Stable ids — one bar per document (not useId) for consistent SSR/hydration. */
const SEARCH_INPUT_ID = 'platform-console-school-search';
const NOTIFY_PANEL_ID = 'platform-console-notify-panel';
const ACCOUNT_PANEL_ID = 'platform-console-account-panel';

type GrantLite = {
  id: string;
  status: string;
  purpose: string;
  ticketRef: string;
  breakGlass: boolean;
  expiresAt: string;
};

type Notice = {
  id: string;
  title: string;
  detail: string;
  href: string;
  tone: 'pending' | 'urgent';
};

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6 17h12l-1.2-1.8a6.2 6.2 0 0 1-1-3.4V9.5a4.8 4.8 0 1 0-9.6 0v2.3c0 1.2-.35 2.4-1 3.4L6 17Z"
      />
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        d="M10 19a2 2 0 0 0 4 0"
      />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M16.2 16.2 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      aria-hidden="true"
      focusable="false"
      style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 0.15s ease' }}
    >
      <path
        d="M6 9l6 6 6-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Compact Control Centre header: location, global school search, environment,
 * notifications, administrator profile. Search routes to the schools registry filter.
 */
export function PlatformSessionBar({
  email,
  accountId,
  mfaEnabled,
}: {
  email: string | null;
  accountId: string;
  mfaEnabled: boolean;
}) {
  const pathname = usePathname() || '/platform';
  const router = useRouter();
  const rootRef = useRef<HTMLElement>(null);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [searchQ, setSearchQ] = useState('');

  const section = useMemo(() => getPlatformMenuGroupByHref(pathname), [pathname]);
  const sectionLabel = section?.navLabel ?? 'Overview';

  const loadNotices = useCallback(async () => {
    setLoadError(false);
    try {
      const [grantsRes, retroRes, msgRes] = await Promise.all([
        browserApi('/platform/support-grants', { method: 'GET', csrf: false }),
        browserApi('/platform/support-grants/break-glass/pending-retrospective', {
          method: 'GET',
          csrf: false,
        }),
        browserApi('/platform/messaging/summary', { method: 'GET', csrf: false }),
      ]);
      const next: Notice[] = [];
      if (msgRes.ok) {
        const data = (await msgRes.json()) as {
          notices?: Array<{
            id: string;
            title: string;
            detail: string;
            href: string;
          }>;
        };
        for (const n of data.notices ?? []) {
          next.push({
            id: n.id,
            title: n.title,
            detail: n.detail,
            href: n.href,
            tone: 'pending',
          });
        }
      }
      if (grantsRes.ok) {
        const data = (await grantsRes.json()) as { grants?: GrantLite[] };
        for (const g of data.grants ?? []) {
          if (g.status !== 'pending') continue;
          next.push({
            id: `pending-${g.id}`,
            title: g.breakGlass ? 'Break-glass pending' : 'Grant needs approval',
            detail: `${g.purpose} · ${g.ticketRef}`,
            href: '/platform/support-grants',
            tone: g.breakGlass ? 'urgent' : 'pending',
          });
        }
      }
      if (retroRes.ok) {
        const data = (await retroRes.json()) as { grants?: GrantLite[] };
        for (const g of data.grants ?? []) {
          next.push({
            id: `retro-${g.id}`,
            title: 'Break-glass review due',
            detail: `${g.purpose} · ${g.ticketRef}`,
            href: '/platform/support-grants',
            tone: 'urgent',
          });
        }
      }
      setNotices(next.slice(0, 12));
    } catch {
      setLoadError(true);
      setNotices([]);
    }
  }, []);

  useEffect(() => {
    void loadNotices();
  }, [loadNotices, pathname]);

  useEffect(() => {
    if (!notifyOpen && !accountOpen) return;
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setNotifyOpen(false);
        setAccountOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setNotifyOpen(false);
        setAccountOpen(false);
      }
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [notifyOpen, accountOpen]);

  const count = notices.length;
  const initials = (email ?? 'P').slice(0, 1).toUpperCase();
  const displayName = email?.split('@')[0] ?? accountId.slice(0, 8);

  function onSearch(e: FormEvent) {
    e.preventDefault();
    const q = searchQ.trim();
    const href = q
      ? `/platform/schools?q=${encodeURIComponent(q)}`
      : '/platform/schools';
    router.push(href);
  }

  async function onLogout() {
    setSigningOut(true);
    try {
      await browserApi('/platform/auth/logout', { method: 'POST', csrf: true });
    } finally {
      router.replace('/engine/welcome');
      router.refresh();
      setSigningOut(false);
    }
  }

  return (
    <header className="ms-plat-topbar" ref={rootRef}>
      <div className="ms-plat-topbar-left">
        <nav className="ms-plat-topbar-crumb" aria-label="Location">
          <a href="/platform" className="ms-plat-topbar-home">
            Control Centre
          </a>
          <span className="ms-plat-topbar-sep" aria-hidden="true">
            /
          </span>
          <span className="ms-plat-topbar-here" aria-current="page">
            {sectionLabel}
          </span>
        </nav>
      </div>

      <form className="ms-plat-search" role="search" onSubmit={onSearch}>
        <label className="ms-sr-only" htmlFor={SEARCH_INPUT_ID}>
          Search schools
        </label>
        <SearchIcon />
        <input
          id={SEARCH_INPUT_ID}
          type="search"
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          placeholder="Search schools by slug or host"
          autoComplete="off"
        />
        <button type="submit">Search</button>
      </form>

      <div className="ms-plat-topbar-actions">
        <span
          className="ms-plat-env"
          title="Synthetic Target A lab — not a Contabo or production claim"
        >
          Local · Target A
        </span>

        <div className="ms-plat-notify">
          <button
            type="button"
            className="ms-plat-icon-btn"
            aria-label={count ? `Notifications, ${count} open` : 'Notifications'}
            aria-expanded={notifyOpen}
            aria-controls={NOTIFY_PANEL_ID}
            onClick={() => {
              const next = !notifyOpen;
              setNotifyOpen(next);
              setAccountOpen(false);
              if (next) void loadNotices();
            }}
          >
            <BellIcon />
            {count > 0 ? (
              <span className="ms-plat-notify-dot" aria-hidden="true">
                {count > 9 ? '9+' : count}
              </span>
            ) : null}
          </button>

          {notifyOpen ? (
            <div
              id={NOTIFY_PANEL_ID}
              className="ms-plat-notify-panel"
              role="region"
              aria-label="Notifications"
            >
              <div className="ms-plat-notify-head">
                <strong>Attention</strong>
                <button type="button" className="ms-linkish" onClick={() => void loadNotices()}>
                  Refresh
                </button>
              </div>
              {loadError ? (
                <p className="ms-plat-notify-empty">Could not load alerts.</p>
              ) : notices.length === 0 ? (
                <p className="ms-plat-notify-empty">
                  No new messages, pending grants, or break-glass reviews.
                </p>
              ) : (
                <ul className="ms-plat-notify-list">
                  {notices.map((n) => (
                    <li key={n.id}>
                      <a href={n.href} onClick={() => setNotifyOpen(false)}>
                        <span className={n.tone === 'urgent' ? 'ms-plat-notice-urgent' : undefined}>
                          {n.title}
                        </span>
                        <span>{n.detail}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              <a
                className="ms-plat-notify-foot"
                href="/platform/messaging"
                onClick={() => setNotifyOpen(false)}
              >
                Open messaging
              </a>
            </div>
          ) : null}
        </div>

        <div className="ms-plat-account">
          <button
            type="button"
            className="ms-plat-account-trigger"
            aria-expanded={accountOpen}
            aria-controls={ACCOUNT_PANEL_ID}
            aria-haspopup="menu"
            onClick={() => {
              setAccountOpen((v) => !v);
              setNotifyOpen(false);
            }}
          >
            <span className="ms-plat-avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="ms-plat-account-meta">
              <strong>{displayName}</strong>
              <span>Platform owner (Super admin)</span>
            </span>
            <ChevronIcon open={accountOpen} />
          </button>

          {accountOpen ? (
            <div
              id={ACCOUNT_PANEL_ID}
              className="ms-plat-account-panel"
              role="menu"
              aria-label="Account"
            >
              <div className="ms-plat-account-head">
                <strong>{email ?? accountId}</strong>
                <span className={mfaEnabled ? 'ms-plat-badge ms-plat-badge-ok' : 'ms-plat-badge'}>
                  {mfaEnabled ? 'MFA on' : 'MFA required'}
                </span>
              </div>
              <a
                role="menuitem"
                href="/platform/account"
                className="ms-plat-account-item"
                onClick={() => setAccountOpen(false)}
              >
                My account
              </a>
              <a
                role="menuitem"
                href="/platform/readiness"
                className="ms-plat-account-item"
                onClick={() => setAccountOpen(false)}
              >
                Readiness
              </a>
              <a
                role="menuitem"
                href="/platform/security-audit"
                className="ms-plat-account-item"
                onClick={() => setAccountOpen(false)}
              >
                Security audit
              </a>
              <button
                type="button"
                role="menuitem"
                className="ms-plat-account-item ms-plat-account-item--danger"
                disabled={signingOut}
                onClick={() => void onLogout()}
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
