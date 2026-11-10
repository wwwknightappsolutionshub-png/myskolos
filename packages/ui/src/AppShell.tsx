'use client';

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { BrandMark } from './BrandMark';
import { NavIcon, type NavIconName } from './nav-icons';

export type NavItem = {
  /** Omit for section headers (kind: 'section'). */
  href?: string;
  label: string;
  current?: boolean;
  icon?: NavIconName;
  /** Unread / attention count shown beside the label (e.g. new messages). */
  badge?: number;
  /** Section labels group links; they are not navigable. */
  kind?: 'link' | 'section';
  /** Visible label that is not a link (reserved Facilities menus). */
  disabled?: boolean;
};

type NavGroup =
  | { type: 'links'; items: NavItem[] }
  | { type: 'section'; label: string; items: NavItem[] };

function groupNav(nav: NavItem[]): NavGroup[] {
  const groups: NavGroup[] = [];
  let pendingLinks: NavItem[] = [];
  let section: { label: string; items: NavItem[] } | null = null;

  const flushLinks = () => {
    if (pendingLinks.length === 0) return;
    groups.push({ type: 'links', items: pendingLinks });
    pendingLinks = [];
  };
  const flushSection = () => {
    if (!section) return;
    groups.push({ type: 'section', label: section.label, items: section.items });
    section = null;
  };

  for (const item of nav) {
    if (item.kind === 'section') {
      flushLinks();
      flushSection();
      section = { label: item.label, items: [] };
      continue;
    }
    if (section) section.items.push(item);
    else pendingLinks.push(item);
  }
  flushLinks();
  flushSection();
  return groups;
}

function sectionWithCurrent(groups: NavGroup[]): string | null {
  for (const group of groups) {
    if (group.type !== 'section') continue;
    if (group.items.some((item) => item.current)) return group.label;
  }
  return null;
}

function NavLink({ item }: { item: NavItem }) {
  const href = item.href ?? '#';
  const badge = typeof item.badge === 'number' && item.badge > 0 ? item.badge : 0;
  const ariaLabel =
    badge > 0 ? `${item.label}, ${badge > 99 ? '99+' : badge} new` : item.label;
  if (item.disabled || !item.href) {
    return (
      <span className="ms-nav-disabled" aria-disabled="true" title={`${item.label} is not available yet`}>
        {item.icon ? <NavIcon name={item.icon} /> : null}
        <span className="ms-nav-label">{item.label}</span>
      </span>
    );
  }
  return (
    <a
      href={href}
      aria-current={item.current ? 'page' : undefined}
      aria-label={ariaLabel}
      title={ariaLabel}
    >
      {item.icon ? <NavIcon name={item.icon} /> : null}
      <span className="ms-nav-label">{item.label}</span>
      {badge > 0 ? (
        <span className="ms-nav-badge" aria-hidden="true">
          {badge > 99 ? '99+' : badge}
        </span>
      ) : null}
    </a>
  );
}

const MOBILE_NAV_QUERY = '(max-width: 900px)';

function MenuGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        d="M4 7h16M4 12h16M4 17h16"
      />
    </svg>
  );
}

function CloseGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        d="M6 6l12 12M18 6L6 18"
      />
    </svg>
  );
}

/**
 * School / product shell. Categories accordion: one section open at a time,
 * auto-opens the section that contains the current page.
 * Phone/tablet (≤900px): Menu button + off-canvas drawer. Desktop: icon rail.
 */
export function AppShell({
  brand = 'MySkolOS',
  brandNote,
  nav,
  navLabel = 'School application',
  children,
  headerActions,
  autoHide = true,
}: {
  brand?: string;
  /** Short context under the brand (e.g. Platform). */
  brandNote?: string;
  nav: NavItem[];
  /** Accessible name for the primary nav landmark. */
  navLabel?: string;
  children: ReactNode;
  /** Optional controls rendered after brand in the primary navigation landmark. */
  headerActions?: ReactNode;
  /** Collapse to an icon rail; expand on hover or keyboard focus. */
  autoHide?: boolean;
}) {
  const reactId = useId();
  const navId = `${reactId}-school-nav`;
  const groups = useMemo(() => groupNav(nav), [nav]);
  const routeSection = useMemo(() => sectionWithCurrent(groups), [groups]);
  const [openSection, setOpenSection] = useState<string | null>(routeSection);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (routeSection) setOpenSection(routeSection);
  }, [routeSection]);

  useEffect(() => {
    setHydrated(true);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_NAV_QUERY);
    const onChange = () => {
      if (!mq.matches) setDrawerOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const root = document.getElementById(navId);
    const focusables = () => {
      if (!root) return [] as HTMLElement[];
      return [...root.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')].filter(
        (el) => el.tabIndex !== -1 && !el.closest('[hidden]'),
      );
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDrawerOpen(false);
        menuBtnRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab') return;
      const list = focusables();
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen, navId]);

  const closeDrawer = () => {
    setDrawerOpen(false);
    menuBtnRef.current?.focus();
  };

  return (
    <div
      className={autoHide ? 'ms-shell ms-shell--autohide' : 'ms-shell'}
      data-hydrated={hydrated ? 'true' : 'false'}
      data-nav-open={drawerOpen ? 'true' : 'false'}
    >
      <a className="ms-skip" href="#main">
        Skip to content
      </a>
      <header className="ms-mobile-bar">
        <button
          ref={menuBtnRef}
          type="button"
          className="ms-mobile-menu"
          aria-expanded={drawerOpen}
          aria-controls={navId}
          onClick={() => setDrawerOpen((open) => !open)}
        >
          <MenuGlyph />
          Menu
        </button>
        <p className="ms-mobile-bar-brand">
          <span className="ms-nav-mark" aria-hidden="true">
            <BrandMark size={32} />
          </span>
          <span>{brand}</span>
        </p>
      </header>
      <button
        type="button"
        className="ms-nav-backdrop"
        tabIndex={-1}
        aria-hidden="true"
        hidden={!drawerOpen}
        onClick={closeDrawer}
      />
      <aside
        id={navId}
        className="ms-nav"
        aria-label={navLabel}
        role={drawerOpen ? 'dialog' : undefined}
        aria-modal={drawerOpen ? true : undefined}
        data-open={drawerOpen ? 'true' : 'false'}
      >
        <div className="ms-nav-drawer-head">
          <div className="ms-display ms-nav-brand">
            <span className="ms-nav-mark" aria-hidden="true">
              <BrandMark size={32} />
            </span>
            <span className="ms-nav-brand-text">{brand}</span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="ms-nav-drawer-close"
            aria-label="Close navigation"
            onClick={closeDrawer}
          >
            <CloseGlyph />
            Close
          </button>
        </div>
        {brandNote ? <div className="ms-nav-kicker">{brandNote}</div> : null}
        <nav
          aria-label={navLabel}
          onClick={(event) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('a[href]')) setDrawerOpen(false);
          }}
        >
          {groups.map((group, index) => {
            if (group.type === 'links') {
              return (
                <div key={`links-${index}`} className="ms-nav-ungrouped">
                  {group.items.map((item) => (
                    <NavLink key={item.href ?? item.label} item={item} />
                  ))}
                </div>
              );
            }

            const open = openSection === group.label;
            const panelId = `${reactId}-section-${index}`;
            const labelId = `${reactId}-label-${index}`;

            return (
              <div
                key={`section-${group.label}-${index}`}
                className="ms-nav-section-block"
                data-open={open ? 'true' : 'false'}
              >
                <button
                  type="button"
                  className="ms-nav-section-toggle"
                  id={labelId}
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() =>
                    setOpenSection((prev) => (prev === group.label ? null : group.label))
                  }
                >
                  <span className="ms-nav-label">{group.label}</span>
                  <span className="ms-nav-section-chevron" aria-hidden="true">
                    {open ? '▾' : '▸'}
                  </span>
                </button>
                <div
                  id={panelId}
                  className="ms-nav-section-panel"
                  role="group"
                  aria-labelledby={labelId}
                  hidden={!open}
                >
                  {group.items.map((item) => (
                    <NavLink key={item.href ?? item.label} item={item} />
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
        {headerActions ? <div className="ms-nav-actions">{headerActions}</div> : null}
      </aside>
      <main id="main" className="ms-main" tabIndex={-1} inert={drawerOpen || undefined}>
        {children}
      </main>
    </div>
  );
}
