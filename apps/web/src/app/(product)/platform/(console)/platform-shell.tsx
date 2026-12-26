'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { BrandMark } from '@myskolos/ui';
import { PlatformSessionBar } from './session-bar';
import { PlatformAccordionCoordinator } from './platform-accordion';

const STORAGE_KEY = 'myskolos.platform.navExpanded';
const DESKTOP_NAV_MQ = '(min-width: 901px)';

/**
 * Platform Control Centre frame — expandable sidebar + main column.
 * Expansion preference is remembered locally (no server secret).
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
  const [expanded, setExpanded] = useState(true);
  const [desktopPref, setDesktopPref] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let pref = true;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw === '0') pref = false;
      if (raw === '1') pref = true;
    } catch {
      /* ignore */
    }
    setDesktopPref(pref);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const mq = window.matchMedia(DESKTOP_NAV_MQ);
    const apply = () => setExpanded(mq.matches ? desktopPref : false);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [ready, desktopPref]);

  const setExpandedWithPref = (next: boolean) => {
    setExpanded(next);
    if (!ready) return;
    const mq = window.matchMedia(DESKTOP_NAV_MQ);
    if (!mq.matches) return;
    setDesktopPref(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  };

  return (
    <div
      className={
        expanded
          ? 'ms-shell ms-shell--platform ms-shell--platform-enterprise'
          : 'ms-shell ms-shell--platform ms-shell--platform-enterprise ms-shell--platform-collapsed'
      }
      data-nav-expanded={expanded ? 'true' : 'false'}
    >
      <a className="ms-skip" href="#main">
        Skip to content
      </a>
      <aside className="ms-nav ms-plat-nav-aside" aria-label="Platform administration">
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
            title={expanded ? 'Collapse navigation' : 'Expand navigation'}
            onClick={() => setExpandedWithPref(!expanded)}
          >
            <span className="ms-plat-nav-collapse-icon" aria-hidden="true">
              {expanded ? '‹' : '›'}
            </span>
            <span className="ms-nav-label">{expanded ? 'Collapse' : 'Expand'}</span>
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
