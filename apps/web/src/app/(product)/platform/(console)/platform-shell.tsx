'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { BrandMark } from '@myskolos/ui';
import { PlatformSessionBar } from './session-bar';
import { PlatformAccordionCoordinator } from './platform-accordion';

const STORAGE_KEY = 'myskolos.platform.navExpanded';
const DESKTOP_NAV_MQ = '(min-width: 901px)';

/**
 * Platform Control Centre frame — icon rail by default; expands on hover or when pinned.
 */
export function PlatformShell({
  nav,
  sessionEmail,
  sessionAccountId,
  sessionMfaEnabled,
  children,
}: {
  nav: ReactNode;
  sessionEmail: string | null;
  sessionAccountId: string;
  sessionMfaEnabled: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [navPinned, setNavPinned] = useState(false);
  const [navHover, setNavHover] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let pinned = false;
    try {
      pinned = window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      /* ignore */
    }
    setNavPinned(pinned);
    setReady(true);
  }, []);

  useEffect(() => {
    setNavHover(false);
    setMobileOpen(false);
  }, [pathname]);

  const isDesktop =
    ready && typeof window !== 'undefined' && window.matchMedia(DESKTOP_NAV_MQ).matches;
  const expanded = isDesktop ? navPinned || navHover : mobileOpen;

  function setPinned(next: boolean) {
    setNavPinned(next);
    if (!next) setNavHover(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  }

  function onTogglePin() {
    setPinned(!navPinned);
  }

  return (
    <div
      className={
        expanded
          ? 'ms-shell ms-shell--platform ms-shell--platform-enterprise'
          : 'ms-shell ms-shell--platform ms-shell--platform-enterprise ms-shell--platform-collapsed'
      }
      data-nav-expanded={expanded ? 'true' : 'false'}
      data-nav-pinned={navPinned ? 'true' : 'false'}
    >
      <a className="ms-skip" href="#main">
        Skip to content
      </a>
      <aside
        className="ms-nav ms-plat-nav-aside"
        aria-label="Platform administration"
        onMouseEnter={() => {
          if (ready && window.matchMedia(DESKTOP_NAV_MQ).matches) setNavHover(true);
        }}
        onMouseLeave={() => setNavHover(false)}
        onFocusCapture={() => {
          if (ready && window.matchMedia(DESKTOP_NAV_MQ).matches) setNavHover(true);
        }}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setNavHover(false);
        }}
      >
        <div className="ms-plat-nav-top">
          <div className="ms-display ms-nav-brand">
            <span className="ms-nav-mark" aria-hidden="true">
              <BrandMark size={32} />
            </span>
            <span className="ms-nav-brand-text">MySkolOS</span>
          </div>
          <button
            type="button"
            className="ms-plat-nav-collapse"
            aria-expanded={expanded}
            aria-controls="platform-nav-scroll"
            title={
              navPinned
                ? 'Unpin navigation (collapse to icon rail)'
                : expanded
                  ? 'Pin navigation open'
                  : 'Expand navigation'
            }
            onClick={() => {
              const desktop = window.matchMedia(DESKTOP_NAV_MQ).matches;
              if (desktop) onTogglePin();
              else setMobileOpen((v) => !v);
            }}
          >
            <span className="ms-plat-nav-collapse-icon" aria-hidden="true">
              {expanded ? '‹' : '›'}
            </span>
            <span className="ms-nav-label">
              {navPinned ? 'Unpin' : expanded ? 'Pin open' : 'Expand'}
            </span>
          </button>
        </div>
        <p className="ms-nav-kicker">Control Centre</p>
        <div id="platform-nav-scroll" className="ms-plat-nav-scroll">
          {nav}
        </div>
      </aside>
      <main id="main" className="ms-main" tabIndex={-1}>
        <PlatformAccordionCoordinator />
        <PlatformSessionBar
          email={sessionEmail}
          accountId={sessionAccountId}
          mfaEnabled={sessionMfaEnabled}
        />
        {children}
      </main>
    </div>
  );
}